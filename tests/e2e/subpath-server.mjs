#!/usr/bin/env node
/**
 * Zero-dependency static HTTP server mounting `dist/` under a nested subpath
 * (`/nested/studio/`) with ZERO COOP/COEP headers to verify real GitHub Pages /
 * static subpath compatibility for single-threaded Rust WASM + Vite `./` builds.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const PORT = Number(process.env.SUBPATH_PORT || 4179);
const PREFIX = "/nested/studio";
const DIST_DIR = path.resolve(process.cwd(), "dist");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (urlPath === PREFIX) {
    res.writeHead(302, { Location: `${PREFIX}/` });
    res.end();
    return;
  }
  if (!urlPath.startsWith(`${PREFIX}/`)) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found (expected subpath /nested/studio/)");
    return;
  }
  const rel = urlPath.slice(PREFIX.length + 1) || "index.html";
  const resolved = path.resolve(DIST_DIR, rel);
  if (!resolved.startsWith(DIST_DIR) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end(`Missing static asset: ${rel}`);
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    // Intentionally NO Cross-Origin-Opener-Policy / Cross-Origin-Embedder-Policy headers!
  });
  fs.createReadStream(resolved).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[subpath-server] Serving dist/ at http://127.0.0.1:${PORT}${PREFIX}/ (no COOP/COEP headers)`);
});
