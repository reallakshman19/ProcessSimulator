#!/usr/bin/env node
/**
 * Copies locally installed `occt-import-js` (v0.0.23) JS + WASM runtime files
 * into `public/occt/` so Vite bundles them under relative `./occt/` with zero CDN calls.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const srcDir = path.join(root, "node_modules", "occt-import-js", "dist");
const dstDir = path.join(root, "public", "occt");
const required = ["occt-import-js.js", "occt-import-js.wasm"];

if (!fs.existsSync(srcDir)) {
  console.error("[setup:occt] node_modules/occt-import-js/dist not found.");
  console.error("Install optional dependency first: npm install occt-import-js@0.0.23");
  process.exit(1);
}

fs.mkdirSync(dstDir, { recursive: true });
for (const file of required) {
  const from = path.join(srcDir, file);
  const to = path.join(dstDir, file);
  if (!fs.existsSync(from)) {
    console.error(`[setup:occt] Missing expected file: ${from}`);
    process.exit(1);
  }
  fs.copyFileSync(from, to);
  console.log(`[setup:occt] Copied ${file} -> public/occt/${file} (${fs.statSync(to).size} bytes)`);
}
console.log("[setup:occt] Local OCCT WASM runtime ready. Rebuild with `npm run build`.");
