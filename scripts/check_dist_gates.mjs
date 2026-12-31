#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const distDir = path.join(root, "dist");
const assetsDir = path.join(distDir, "assets");
const errors = [];

if (!fs.existsSync(path.join(distDir, "index.html"))) {
  errors.push("dist/index.html missing (run npm run build first).");
}
if (!fs.existsSync(assetsDir)) {
  errors.push("dist/assets directory missing.");
} else {
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files.filter((f) => f.endsWith(".js"));
  const wasmFiles = files.filter((f) => f.endsWith(".wasm"));
  if (jsFiles.length < 2) {
    errors.push(`Expected code-split JS chunks (incl. lazy microgridPack), found only ${jsFiles.length}.`);
  }
  if (!wasmFiles.some((f) => f.includes("motion_wasm"))) {
    errors.push("Expected motion_wasm*.wasm asset in dist/assets.");
  }
  const hasMicrogridChunk = jsFiles.some((f) => f.toLowerCase().includes("microgrid"));
  if (!hasMicrogridChunk) {
    errors.push("Expected lazy-loaded microgridPack JS chunk in dist/assets.");
  }
  const indexHtml = fs.readFileSync(path.join(distDir, "index.html"), "utf-8");
  const entryMatches = [...indexHtml.matchAll(/assets\/([^"']+\.js)/g)].map((m) => m[1]);
  for (const ef of entryMatches) {
    const p = path.join(assetsDir, ef);
    if (!fs.existsSync(p)) {
      errors.push(`Entry chunk referenced in index.html missing: ${ef}`);
      continue;
    }
    const kb = Math.round(fs.statSync(p).size / 1024);
    console.log(`[GATE] Entry chunk ${ef}: ${kb} KB`);
    if (kb > 1600) {
      errors.push(`Entry chunk ${ef} (${kb} KB) exceeds 1600 KB budget.`);
    }
  }
}

const packsDistDir = path.join(distDir, "packs");
const expectedPacks = [
  "universal-foundation.cmspack.json",
  "universal-thermal-hvac.cmspack.json",
  "universal-water-civil.cmspack.json",
];
for (const pf of expectedPacks) {
  const full = path.join(packsDistDir, pf);
  if (!fs.existsSync(full)) {
    errors.push(`Missing starter pack in dist/packs/: ${pf}`);
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(full, "utf-8"));
      if (parsed.schema_version !== "universal-pack-v1") {
        errors.push(`Starter pack ${pf} has unexpected schema_version '${parsed.schema_version}'.`);
      }
    } catch (e) {
      errors.push(`Starter pack ${pf} invalid JSON: ${String(e)}`);
    }
  }
}

if (errors.length) {
  console.error("[FAIL] Distribution Gate Checks Failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("[PASS] All distribution bundle, lazy-pack, WASM, and starter-pack gates passed.");
