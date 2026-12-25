// Serves a folder on this computer the way GitHub Pages does: any site may read it.
//   node tools/serve.mjs dist [--port 8080]
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const root = path.resolve(process.argv[2] || "dist");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]) || 8080;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain" };

http.createServer(async (request, response) => {
  let file = path.join(root, path.normalize(decodeURIComponent(new URL(request.url, "http://local").pathname)));
  try {
    if (!file.startsWith(root)) throw new Error("outside");
    if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
    await stat(file);
    const type = TYPES[path.extname(file)] || "application/octet-stream";
    response.writeHead(200, { "Content-Type": `${type}${/text|json/.test(type) ? "; charset=utf-8" : ""}`, "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404, { "Access-Control-Allow-Origin": "*" }).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`Open http://127.0.0.1:${port}/`));
