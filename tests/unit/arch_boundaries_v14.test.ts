import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...collectTsFiles(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

function extractImports(src: string): string[] {
  const specs: string[] = [];
  const re = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) specs.push(m[1]);
  return specs;
}

describe("5-Layer Generalized Platform Architecture Boundaries", () => {
  const srcRoot = resolve(process.cwd(), "src");

  it("Layer 1 (src/contracts/) and Layer 2 (src/sim/) stay 100% headless (no React, Three.js, UI, or Shells)", () => {
    const violations: string[] = [];
    for (const sub of ["contracts", "sim"]) {
      for (const file of collectTsFiles(join(srcRoot, sub))) {
        const rel = relative(srcRoot, file).replace(/\\/g, "/");
        for (const imp of extractImports(readFileSync(file, "utf-8"))) {
          if (imp === "react" || imp.startsWith("three") || imp.includes("@react-three") || imp.includes("/ui/") || imp.includes("/shells/") || imp.includes("/render/")) {
            violations.push(`${rel} illegally imports "${imp}"`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("keeps shared contracts below macros and the store independent of rendering", () => {
    for (const layer of ["contracts", "sim", "state"]) {
      for (const file of collectTsFiles(join(srcRoot, layer))) {
        for (const spec of extractImports(readFileSync(file, "utf8"))) {
          const dest = relative(srcRoot, resolve(file, "..", spec)).split(/[\\/]/)[0];
          expect(dest, file + " imports " + spec).not.toBe("render");
          if (layer !== "state") expect(dest, file + " imports " + spec).not.toBe("macros");
        }
      }
    }
  });

  it("Layer 3 (src/packs/) stays data/domain-only and never imports UI or Audience Shells", () => {
    const violations: string[] = [];
    for (const file of collectTsFiles(join(srcRoot, "packs"))) {
      const rel = relative(srcRoot, file).replace(/\\/g, "/");
      for (const imp of extractImports(readFileSync(file, "utf-8"))) {
        if (imp === "react" || imp.includes("/ui/") || imp.includes("/shells/") || imp.includes("/render/")) {
          violations.push(`${rel} illegally imports "${imp}"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
