import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildUniversalPackAiPrompt,
  clearInstalledUniversalPacks,
  installUniversalPack,
  listPackExporters,
  listRouteStrategies,
  TsFallbackEngine,
  uninstallUniversalPack,
  validateSceneIr,
  validateUniversalPackV1,
} from "../../src/macros_test_bridge";

const STARTER_FILES = [
  "public/packs/universal-foundation.cmspack.json",
  "public/packs/universal-thermal-hvac.cmspack.json",
  "public/packs/universal-water-civil.cmspack.json",
];

describe("Phase E6 Part 2 (v0.20): Drop-In Starter Universal Packs (.cmspack.json) & AI Pack Prompt", () => {
  it("validates, installs, simulates, and exports from all 3 drop-in .cmspack.json starter packs", async () => {
    await clearInstalledUniversalPacks();
    for (const rel of STARTER_FILES) {
      const raw = JSON.parse(readFileSync(resolve(process.cwd(), rel), "utf-8"));
      const chk = validateUniversalPackV1(raw);
      expect(chk.ok).toBe(true);
      if (!chk.ok) continue;

      const res = await installUniversalPack(chk.pack, { persist: false, source: "starter_catalog" });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      // Verify declared routes are now live in socketRouter
      for (const rp of chk.pack.route_profiles ?? []) {
        expect(listRouteStrategies()).toContain(rp.kind);
      }

      // Verify every IR preset runs cleanly in TsFallbackEngine and exports via its declarative exporters
      for (const pr of chk.pack.presets ?? []) {
        if (pr.kind !== "ir") continue;
        const vScene = validateSceneIr(pr.data);
        expect(vScene.ok).toBe(true);
        if (!vScene.ok) continue;
        const eng = new TsFallbackEngine(vScene.scene);
        for (let i = 0; i < 60; i++) eng.step(0.016);
        const snap = eng.snapshot();
        expect(snap.status).toBe("OK");

        const exps = listPackExporters([chk.pack.id]);
        expect(exps.length).toBeGreaterThanOrEqual(2);
        for (const ex of exps) {
          const art = ex.exportScene(vScene.scene, snap);
          expect(art.content.length).toBeGreaterThan(40);
        }
      }

      await uninstallUniversalPack(chk.pack.id);
    }
  });

  it("generates a structured AI Universal Pack prompt targeting universal-pack-v1", () => {
    const prompt = buildUniversalPackAiPrompt("Rocket LOX/RP-1 Turbopump Feed System");
    expect(prompt).toContain("universal-pack-v1");
    expect(prompt).toContain("Rocket LOX/RP-1 Turbopump Feed System");
    expect(prompt).toContain("route_profiles");
    expect(prompt).toContain("export_templates");
  });
});
