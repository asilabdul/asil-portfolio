// Tiny static server for dist/. Usage: node serve.mjs [port] [dir]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const dir = process.argv[3] ?? "dist";
const dist = fileURLToPath(new URL(`./${dir}/`, import.meta.url));
const port = Number(process.argv[2] ?? 4173);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".otf": "font/otf",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webp": "image/webp",
};

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = normalize(join(dist, path.endsWith("/") ? `${path}index.html` : path));
  if (!file.startsWith(normalize(dist))) return res.writeHead(403).end();
  try {
    let body = await readFile(file);
    const headers = { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ""); // browsers need this to jump around in a video
    if (range) {
      const start = Number(range[1]);
      const end = Math.min(range[2] ? Number(range[2]) : Infinity, body.length - 1);
      res.writeHead(206, { ...headers, "content-range": `bytes ${start}-${end}/${body.length}`, "accept-ranges": "bytes" });
      return res.end(body.subarray(start, end + 1));
    }
    if (/gzip/.test(req.headers["accept-encoding"] ?? "") && !/^\.(pdf|woff2?|mp3|mp4|webp)$/.test(extname(file))) {
      body = gzipSync(body);
      headers["content-encoding"] = "gzip";
    }
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
  }
}).listen(port, () => console.log(`serving ${dir}/ on http://localhost:${port}`));
