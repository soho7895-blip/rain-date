// Turns one vendor's settings into the files of its site. tools/build.mjs and the page that
// makes a site in the browser both use this, so they write the same files.

/** The text of {{NAME}} and the rest, for one vendor. */
export const deskValues = (config, { base, repo }) => ({
  ID: config.id, NAME: config.name, NETWORK: config.network, TRADE: config.trade, TRADE_LOWER: config.trade[0].toLowerCase() + config.trade.slice(1),
  ABOUT: config.about, PHONE: config.phone, EMAIL: config.email, COLOR: config.color, REF: config.bookings[0].ref, PLANNER: base, REPO: repo,
  INITIALS: config.name.replace(/^The /, "").split(" ").map(word => word[0]).slice(0, 2).join(""),
});

/** js/config.js: the settings as a module. :param base: The address of the planner's page. */
export const configModule = (config, planners, base) => `// Written by tools/build.mjs from vendors/${config.id}.json.\nexport const CONFIG = ${JSON.stringify(config, null, 2)};\n\n// The planners whose pages may open this vendor's move window.\nexport const PLANNERS = ${JSON.stringify(planners)};\n\n// Where "plan a new day for everyone" on this site leads.\nexport const PLANNER_PAGE = ${JSON.stringify(base)};\n`;

/** What stands for a value in a template site. Letters only, so every file format takes it. */
export const token = name => (name === "NETWORK" ? "qqnetworkqq" : `qq${name}qq`);

const escape = text => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Put a vendor's values in place of the tokens of one template file.
 *
 * :param path: The file's path. HTML and SVG get escaped text; the values that reach the
 *   other files were cleaned of quotes and braces in settings.js.
 * :return: {path, text}
 */
export function fillFile({ path, text }, values) {
  const encode = /\.(html|svg)$/.test(path) ? escape : value => value;
  const put = (string, code) => string.replace(/qq([A-Za-z_]+?)qq/g, (all, name) => {
    const value = values[name.toUpperCase()];
    return value === undefined ? all : code(value);
  });
  return { path: put(path, value => value), text: put(text, encode) };
}
