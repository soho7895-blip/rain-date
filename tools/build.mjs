// Builds dist/: the planner at its root and one site per vendor under desks/.
//
//   node tools/build.mjs [--base https://example.org/rain-date/] [--desks desks.json]
//   node tools/build.mjs --only my-shop.json     one vendor's site, at the root of dist/
//   --out folder                                 write there instead of dist/
//
// --base is where the planner will be served. Vendor sites go under it unless --desks
// names a JSON file of {"marquee": "https://marquee.example/", ...} for other origins.
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseExternalAgent } from "../vendor/agentify-website/runtime/kernel.js";
import { safeName } from "../vendor/agentify-website/runtime/runner.js";
import { configModule, deskValues, token } from "../site/make/desk-site.js";
import { manifest } from "./manifest.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKILL = path.join(ROOT, "vendor/agentify-website");
const REPO = "https://github.com/soho7895-blip/rain-date";
const ORDER = ["permit", "marquee", "kitchen", "band", "bounce"];
const NICE_TO_HAVE = ["bounce"];

const option = name => {
  const at = process.argv.indexOf(name);
  return at < 0 ? null : process.argv[at + 1];
};
const BASE = new URL(option("--base") || "https://soho7895-blip.github.io/rain-date/").href;
const deskHosts = option("--desks") ? JSON.parse(await readFile(option("--desks"), "utf8")) : {};
const DIST = path.resolve(option("--out") || path.join(ROOT, "dist"));

const read = file => readFile(path.join(ROOT, file), "utf8");
const escape = text => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fill = (text, values, encode = value => value) => text.replace(/\{\{([A-Z_]+)\}\}/g, (all, name) => {
  if (!(name in values)) throw new Error(`No value for ${all}`);
  return encode(values[name]);
});

/** Copy the parts every site needs: runtime, shared modules, styles and the font. */
async function copyCommon(out) {
  await cp(path.join(SKILL, "runtime"), path.join(out, "runtime"), { recursive: true });
  await mkdir(path.join(out, "js"), { recursive: true });
  for (const file of ["dates.js", "dom.js"]) await cp(path.join(ROOT, "shared", file), path.join(out, "js", file));
  await cp(path.join(ROOT, "shared/base.css"), path.join(out, "base.css"));
  await cp(path.join(ROOT, "shared/assistant.js"), path.join(out, "js/assistant.js"));
  await cp(path.join(ROOT, "site/fonts"), path.join(out, "fonts"), { recursive: true });
}

/** Parse and check the network with the runtime's own parser, and write the public files. */
function buildNetwork(out, network) {
  const output = execFileSync(process.execPath, [
    path.join(SKILL, "scripts/build_network.mjs"), path.join(out, `${network}.hocon`), "--manifest", path.join(out, "agent-manifest.json"),
  ], { encoding: "utf8" });
  const warnings = output.split("\n").filter(line => line.startsWith("WARNING"));
  if (warnings.length) console.log(`${network}:\n  ${warnings.join("\n  ")}`);
}

const json = value => `${JSON.stringify(value, null, 2)}\n`;

async function buildDesk(config, out, values = deskValues(config, { base: BASE, repo: REPO })) {
  await mkdir(out, { recursive: true });
  await copyCommon(out);
  await cp(path.join(ROOT, "vendor-kit/js"), path.join(out, "js"), { recursive: true });
  await cp(path.join(ROOT, "vendor-kit/bridge"), path.join(out, "bridge"), { recursive: true });
  for (const file of ["site.js", "site-actions.js", "styles.css"]) await cp(path.join(ROOT, "vendor-kit", file), path.join(out, file));
  const footer = config.example
    ? `${escape(config.name)} is a made-up vendor in the <a href="${escape(BASE)}">Rain Date</a> example. This site runs on its own files and rules, from one settings file: <a href="${REPO}/blob/main/vendors/${escape(config.id)}.json">${escape(config.id)}.json</a>.`
    : `Planners such as <a href="${escape(BASE)}">Rain Date</a> can ask this site which days are free.`;
  const page = (await read("vendor-kit/index.html")).replace("{{FOOTER}}", () => footer);
  await writeFile(path.join(out, "index.html"), fill(page, values, escape));
  await writeFile(path.join(out, "favicon.svg"), fill(await read("vendor-kit/favicon.svg"), values, escape));
  await writeFile(path.join(out, "js/config.js"), configModule(config, config.planners || [new URL(BASE).origin], BASE));
  await writeFile(path.join(out, `${config.network}.hocon`), fill(await read("vendor-kit/network.hocon"), values));
  const queries = [...(await readFile(path.join(out, `${config.network}.hocon`), "utf8")).match(/"sample_queries": \[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
  await writeFile(path.join(out, "agent-manifest.json"), json(manifest({
    brand: config.name, network: config.network, frontMan: `${config.network}_desk`,
    description: `Ask ${config.name} about ${values.TRADE_LOWER}, terms, free days and moving a booking.`,
    queries, tools: ["get_desk_facts", "quote_move", "move_booking"], color: config.color,
  })));
  await writeFile(path.join(out, "links.json"), json({ version: 1, networks: { [config.network]: {} } }));
  buildNetwork(out, config.network);
}

/**
 * What the "Make your own desk" page needs: the files that differ between vendors, with
 * tokens for the values, and the names of the files that every vendor's site shares.
 */
async function buildTemplate(sample) {
  const out = await mkdtemp(path.join(tmpdir(), "desk-"));
  const names = ["ID", "NAME", "NETWORK", "TRADE", "TRADE_LOWER", "ABOUT", "PHONE", "EMAIL", "COLOR", "REF", "INITIALS"];
  const values = { ...Object.fromEntries(names.map(name => [name, token(name)])), PLANNER: BASE, REPO };
  await buildDesk({ id: values.ID, name: values.NAME, network: values.NETWORK, trade: values.TRADE, color: values.COLOR, bookings: [] }, out, values);
  const template = { from: `../${path.relative(DIST, sample).split(path.sep).join("/")}/`, planners: [new URL(BASE).origin], planner: BASE, shared: [], files: [{ path: ".nojekyll", text: "" }] };
  const entries = await readdir(out, { recursive: true, withFileTypes: true });
  for (const entry of entries.filter(item => item.isFile())) {
    const full = path.join(entry.parentPath, entry.name);
    const name = path.relative(out, full).split(path.sep).join("/");
    if (name === "js/config.js") continue;
    const text = await readFile(full, "utf8");
    if (/qq[A-Za-z_]+?qq/.test(name + text)) template.files.push({ path: name, text });
    else template.shared.push(name);
  }
  template.shared.sort();
  await rm(out, { recursive: true });
  await writeFile(path.join(DIST, "make/template.json"), json(template));
}

async function buildPlanner(configs) {
  const url = config => new URL(config.network, deskHosts[config.id] || `${BASE}desks/${config.id}/`).href;
  const site = config => url(config).slice(0, -config.network.length);
  await copyCommon(DIST);
  await cp(path.join(ROOT, "site"), DIST, { recursive: true });
  await writeFile(path.join(DIST, "js/desks.js"), `// Written by tools/build.mjs: the example's vendors and where their sites are.\nexport const DEMO_DESKS = ${JSON.stringify(configs.map(config => ({
    id: config.id, name: config.name, what: config.bookings[0].what, ref: config.bookings[0].ref, url: url(config), must: !NICE_TO_HAVE.includes(config.id),
  })), null, 2)};\n`);
  const links = configs.map(config => `<li><a href="${escape(site(config))}">${escape(config.name)}</a><span>${escape(config.trade)}, booking ${escape(config.bookings[0].ref)}</span></li>`).join("");
  await writeFile(path.join(DIST, "index.html"), fill(await read("site/index.html"), { BASE, REPO, DESK_LINKS: links }));
  await writeFile(path.join(DIST, "make/index.html"), fill(await read("site/make/index.html"), { REPO }));
  const hocon = fill(await read("site/rain_date.hocon"), {
    LINK_LABELS: configs.map(config => `        ${JSON.stringify(url(config))}: ${JSON.stringify(config.name)}`).join(",\n"),
    PEER_LINES: configs.map(config => `- ${config.trade}: ask ${safeName(parseExternalAgent(url(config), new URL(url(config)).origin).agentName)}.`).join("\n"),
    PEERS: configs.map(config => `                ${JSON.stringify(url(config))}`).join(",\n"),
  });
  await writeFile(path.join(DIST, "rain_date.hocon"), hocon);
  const queries = [...hocon.match(/"sample_queries": \[([\s\S]*?)\n\s*\]/)[1].matchAll(/^\s*"(.*)",?$/gm)].map(match => match[1]);
  await writeFile(path.join(DIST, "agent-manifest.json"), json(manifest({
    brand: "Rain Date", network: "rain_date", frontMan: "rain_date_planner",
    description: "Compare days, ask vendors, read their replies and write the notice for an outdoor event that rain may move.",
    queries, peers: [...new Set(configs.map(config => new URL(url(config)).origin))],
    tools: ["get_event", "ask_vendors", "get_reply_form", "record_reply", "set_needed", "set_limits", "choose_day", "get_notice_facts", "set_notice", "safest_order"],
    color: "#22343f",
  })));
  await writeFile(path.join(DIST, "links.json"), json({ version: 1, networks: { rain_date: {} } }));
  buildNetwork(DIST, "rain_date");
}

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });
const only = option("--only");
if (only) {
  const config = JSON.parse(await readFile(only, "utf8"));
  await buildDesk(config, DIST);
  console.log(`Built ${config.name}'s own site in dist/. Trusted planners: ${(config.planners || [new URL(BASE).origin]).join(", ")}`);
} else {
  const files = (await readdir(path.join(ROOT, "vendors"))).filter(file => file.endsWith(".json"));
  const configs = await Promise.all(files.map(async file => JSON.parse(await read(`vendors/${file}`))));
  configs.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
  await buildPlanner(configs);
  for (const config of configs) await buildDesk(config, path.join(DIST, "desks", config.id));
  await buildTemplate(path.join(DIST, "desks/band"));
  console.log(`Built the planner and ${configs.length} vendor sites for ${BASE}`);
}
await writeFile(path.join(DIST, ".nojekyll"), "");
