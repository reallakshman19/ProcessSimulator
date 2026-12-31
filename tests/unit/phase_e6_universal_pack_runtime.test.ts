import { describe, expect, it } from "vitest";
import hxDemo from "../../examples/demo_hx_thermal_exchange_sun.scene.json";
import {
  clearInstalledUniversalPacks,
  compileSocketRoutes,
  exportSceneAsUniversalPack,
  getDefaultLinkForRouteKind,
  hydrateInstalledUniversalPacks,
  installUniversalPack,
  listDomainPacks,
  listInstalledUniversalPacks,
  listPackExporters,
  listRouteStrategies,
  resolveSmartRouteKind,
  toggleUniversalPackEnabled,
  uninstallUniversalPack,
  validateSceneIr,
  validateUniversalPackV1,
  type UniversalPackV1,
} from "../../src/macros_test_bridge";

const SAMPLE_UNIVERSAL_PACK: UniversalPackV1 = {
  schema_version: "universal-pack-v1",
  id: "aquaponics-demo",
  version: "1.0.0",
  label: "Aquaponics Closed-Loop Pack",
  icon: "🌱",
  description: "100% declarative zero-code universal pack for fish tank -> biofilter -> growbed.",
  audiences: ["studio", "kids"],
  route_profiles: [
    {
      kind: "nutrient_drip",
      label: "Nutrient Drip Line",
      path_mode: "catmull_sag",
      section_kind: "tube",
      material_preset: "fluid",
      color: "#0f766e",
      flow_stripe: true,
      flow_color: "#34d399",
      flow_speed: 1.8,
      default_link: { kind: "flow", conductance: 2.5, one_way: true, delay_s: 0.3 },
    },
    {
      kind: "insulated_glycol",
      label: "Insulated Glycol Header",
      path_mode: "orthogonal_fillet",
      section_kind: "jacketed_tube",
      color: "#0284c7",
      jacket_color: "#cbd5e1",
      jacket_opacity: 0.42,
      default_link: { kind: "heat_transfer", conductance: 4.0, exchange_scalar: "temp" },
    },
    {
      kind: "twin_feed",
      label: "Twin Supply/Return Bus",
      path_mode: "twin_parallel",
      section_kind: "tube",
      color: "#ef4444",
      secondary_color: "#3b82f6",
    },
  ],
  socket_compat_rules: [
    { id: "aqua_bio", from_roles: ["BIO_OUT"], to_roles: ["GROW_IN"], default_route_kind: "nutrient_drip", bidirectional: false },
  ],
  colormaps: [
    { id: "nitrate", label: "Nitrate Level", unit: "ppm", minDefault: 0, maxDefault: 80, stops: [{ t: 0, hex: "#22c55e" }, { t: 1, hex: "#ef4444" }] },
  ],
  export_templates: [
    { id: "aqua_csv", label: "Aquaponics Water CSV", format: "csv_table", sections: ["params", "compartments", "links"] },
    { id: "aqua_card", label: "Aquaponics Classroom Card", format: "html_card", accent_color: "#0f766e", include_hypothesis_box: true, sections: ["params", "scenarios"] },
  ],
  presets: [
    { id: "aqua_hx", label: "Aquaponics Thermal Loop", icon: "🌱", kind: "ir", audiences: ["studio", "kids"], data: hxDemo as unknown as Record<string, unknown> },
  ],
};

describe("Phase E6 Part 1 (v0.20): Declarative UniversalPackV1 Runtime, Route/Export Compilers & OPFS Store", () => {
  it("fails closed on invalid schema, bad hex colors, or malicious/broken math expressions", () => {
    expect(validateUniversalPackV1(null).ok).toBe(false);
    const bad = validateUniversalPackV1({
      schema_version: "universal-pack-v1",
      id: "Bad Space ID!",
      version: "1.0",
      label: "Bad",
      description: "Bad",
      audiences: [],
      route_profiles: [{ kind: "bad_route", label: "X", path_mode: "invalid", section_kind: "tube", color: "red" }],
      sim_macros: [{ schema_version: "macro-sim-v1", macro_id: "s.bad@1", rules: [{ kind: "expr", expression: "1 + * )(" }] }],
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issues.length).toBeGreaterThanOrEqual(4);
  });

  it("installs a pure JSON UniversalPackV1 at runtime, compiles declarative routes & safe XSS-escaped exports, toggles, persists, and hydrates", async () => {
    await clearInstalledUniversalPacks();
    const res = await installUniversalPack(SAMPLE_UNIVERSAL_PACK, { persist: true, source: "file_import" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.record.fingerprint).toHaveLength(64);
    expect(listDomainPacks("studio").some((p) => p.id === "aquaponics-demo")).toBe(true);
    expect(listRouteStrategies()).toEqual(expect.arrayContaining(["nutrient_drip", "insulated_glycol", "twin_feed"]));
    expect(resolveSmartRouteKind("BIO_OUT", "GROW_IN")).toBe("nutrient_drip");
    expect(getDefaultLinkForRouteKind("nutrient_drip")?.delay_s).toBeCloseTo(0.3, 5);

    // Compile all 3 declarative route kinds into valid 3D nodes
    const mockSockets = {
      "A.out": { fqn: "A.out", instanceId: "A", socketName: "out", role: "BIO_OUT", posMm: [0, 0, 0] as [number, number, number], posScene: [0, 0, 0] as [number, number, number], dirWorld: [1, 0, 0] as [number, number, number], boreMm: 100 },
      "B.in": { fqn: "B.in", instanceId: "B", socketName: "in", role: "GROW_IN", posMm: [3000, 500, 0] as [number, number, number], posScene: [3, 0.5, 0] as [number, number, number], dirWorld: [-1, 0, 0] as [number, number, number], boreMm: 100 },
    };
    const routed = compileSocketRoutes(
      [
        { line_no: "DRIP-1", route_kind: "nutrient_drip", from_socket: "A.out", to_socket: "B.in", od_mm: 90 },
        { line_no: "GLY-2", route_kind: "insulated_glycol", from_socket: "A.out", to_socket: "B.in", od_mm: 110 },
        { line_no: "TWIN-3", route_kind: "twin_feed", from_socket: "A.out", to_socket: "B.in", od_mm: 100 },
      ],
      mockSockets,
      "mm",
      "m",
    );
    expect(routed.ok).toBe(true);
    if (routed.ok) {
      expect(routed.nodes.some((n) => n.id.includes("nutrient_drip_DRIP_1"))).toBe(true);
      expect(routed.nodes.some((n) => n.id.includes("insulated_glycol_GLY_2_jacket"))).toBe(true);
      expect(routed.nodes.some((n) => n.id.includes("twin_feed_TWIN_3_b"))).toBe(true);
    }

    // Verify safe declarative CSV & HTML card exporters escape HTML tags cleanly
    const vScene = validateSceneIr(hxDemo);
    expect(vScene.ok).toBe(true);
    if (vScene.ok) {
      const injectedTitleScene = { ...vScene.scene, title: `<script>alert("xss")</script> Aquaponics` };
      const exporters = listPackExporters(["aquaponics-demo"]);
      const htmlExp = exporters.find((e) => e.id === "aqua_card");
      const csvExp = exporters.find((e) => e.id === "aqua_csv");
      expect(htmlExp).toBeDefined();
      expect(csvExp).toBeDefined();
      const htmlArt = htmlExp!.exportScene(injectedTitleScene, null);
      expect(htmlArt.content).not.toContain("<script>");
      expect(htmlArt.content).toContain("&lt;script&gt;");
      const csvArt = csvExp!.exportScene(injectedTitleScene, null);
      expect(csvArt.content).toContain("param,hx_fouling_health");
    }

    // Toggle OFF -> disappears from active packs; toggle ON -> restored
    await toggleUniversalPackEnabled("aquaponics-demo", false);
    expect(listDomainPacks("studio").some((p) => p.id === "aquaponics-demo")).toBe(false);
    await toggleUniversalPackEnabled("aquaponics-demo", true);
    expect(listDomainPacks("studio").some((p) => p.id === "aquaponics-demo")).toBe(true);

    // Hydrate from tiered persistence
    const hydrated = await hydrateInstalledUniversalPacks();
    expect(hydrated.some((r) => r.id === "aquaponics-demo")).toBe(true);
    expect(listInstalledUniversalPacks().some((r) => r.id === "aquaponics-demo")).toBe(true);

    await uninstallUniversalPack("aquaponics-demo");
    expect(listDomainPacks("studio").some((p) => p.id === "aquaponics-demo")).toBe(false);
  });

  it("publishes any active SceneIr into a valid, re-installable UniversalPackV1 bundle", () => {
    const v = validateSceneIr(hxDemo);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const published = exportSceneAsUniversalPack(v.scene, { id: "my-hx-pack", label: "My Thermal Pack" });
    const check = validateUniversalPackV1(published);
    expect(check.ok).toBe(true);
    expect(published.presets?.[0]?.id).toBe("my-hx-pack_main");
    expect(published.export_templates?.length).toBe(2);
  });
});
