import { describe, expect, it } from "vitest";
import {
  buildImageToMacroPrompt,
  buildUxmlOverlayPrompt,
  extractUxmlTopologyDigest,
  importUxml,
  mergeUxmlSimOverlay,
  TsFallbackEngine,
  validateSceneIr,
  type UxmlSimOverlayV1,
} from "../../src/macros_test_bridge";

function makeMiniCegXml(): string {
  const esc = (o: unknown) => JSON.stringify(o).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const comps = [
    { id: "p_a", type: "PIPE", normalizedType: "PIPE", pipelineRef: "WT01-A", bore: 200, rawAttributes: { "TEMPERATURE-1": 250, "PRESSURE-1": 1500, "INSULATION-THICKNESS": 50, FLUID: "Water", ORIENTATION: "VERTICAL" }, derived: { engineeringGeometry: { odMm: 219.1 } } },
    { id: "v_1", type: "VALVE", normalizedType: "VALVE", pipelineRef: "WT01-A", bore: 200, rawAttributes: { SUBTYPE: "GATE", "ASSEMBLY-ID": "asm1" }, derived: { engineeringGeometry: { faceToFaceMm: 292, valveOverallHeightMm: 960, valveHandwheelDiaMm: 350 } } },
    { id: "p_b", type: "PIPE", normalizedType: "PIPE", pipelineRef: "WT01-B1", bore: 150, rawAttributes: { "TEMPERATURE-1": 180, "PRESSURE-1": 1500, "INSULATION-THICKNESS": 50, FLUID: "Water" }, derived: { engineeringGeometry: { odMm: 168.3 } } },
  ];
  const anchors = [
    { id: "a1", componentId: "p_a", role: "EP1", point: { x: 0, y: 0, z: 1000 } },
    { id: "a2", componentId: "p_a", role: "EP2", point: { x: 0, y: 0, z: 4000 } },
    { id: "v1", componentId: "v_1", role: "EP1", point: { x: 0, y: 0, z: 4000 } },
    { id: "v2", componentId: "v_1", role: "EP2", point: { x: 292, y: 0, z: 4000 } },
    { id: "b1", componentId: "p_b", role: "EP1", point: { x: 292, y: 0, z: 4000 } },
    { id: "b2", componentId: "p_b", role: "EP2", point: { x: 3500, y: 0, z: 4000 } },
  ];
  return [
    `<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">`,
    `  <Header data="${esc({ createdBy: "piping-adapter" })}" />`,
    `  <Units data="${esc({ coordinates: "MM", bore: "MM", length: "MM", pressure: "kPa", temperature: "C" })}" />`,
    `  <Components>${comps.map((c) => `<Item data="${esc(c)}" />`).join("")}</Components>`,
    `  <Anchors>${anchors.map((a) => `<Item data="${esc(a)}" />`).join("")}</Anchors>`,
    `</UXML>`,
  ].join("\n");
}

describe("Phase E8 Part 1 (v0.22): Image/UXML Multimodal AI Bridge & UxmlSimOverlayV1 Merger", () => {
  it("extracts a compact topology digest from CEG UXML and builds grounded Vision + Overlay prompts", () => {
    const xml = makeMiniCegXml();
    const digRes = extractUxmlTopologyDigest(xml);
    expect(digRes.ok).toBe(true);
    if (!digRes.ok) return;

    expect(digRes.digest.upAxis).toBe("Z_UP");
    expect(digRes.digest.pipelines.length).toBe(2);
    expect(digRes.digest.pipelines[0].temperatureC).toBe(250);
    expect(digRes.digest.interactiveComponents.some((c) => c.id === "v_1")).toBe(true);

    const ovPrompt = buildUxmlOverlayPrompt(digRes.digest, "Simulate gate valve isolation and thermal cool-down");
    expect(ovPrompt).toContain("uxml-sim-overlay-v1");
    expect(ovPrompt).toContain("WT01-A");
    expect(ovPrompt).toContain("v_1");

    const imgPrompt = buildImageToMacroPrompt({ userNotes: "Convert this P&ID sketch", imageName: "hx_pid.png" });
    expect(imgPrompt).toContain("macro-assembly-v2");
    expect(imgPrompt).toContain("hx_pid.png");
  });

  it("merges an AI-authored UxmlSimOverlayV1 non-destructively onto CEG UXML and imports into a runnable simulation", async () => {
    const xml = makeMiniCegXml();
    const overlay: UxmlSimOverlayV1 = {
      schema_version: "uxml-sim-overlay-v1",
      title: "WT01 Enriched Live Thermal Network",
      duration_s: 16,
      params: [
        { id: "v1_open", label: "Main Gate Valve", unit: "x", value: 1.0, min: 0, max: 1, step: 0.05, provenance: "external_reference", control: "slider" },
        { id: "t_a", label: "WT01-A Temp", unit: "C", value: 250, min: 20, max: 300, provenance: "external_reference", control: "readonly" },
        { id: "t_b", label: "WT01-B1 Temp", unit: "C", value: 180, min: 20, max: 300, provenance: "external_reference", control: "readonly" },
      ],
      sim_compartments: [
        { id: "src", label: "Header Feed", capacity: 100, initial_inventory: 85, potential_min: 0, potential_max: 20, is_boundary: true, scalars: { temp: 250 } },
        { id: "c_a", label: "WT01-A", capacity: 80, initial_inventory: 55, potential_min: 0, potential_max: 20, scalars: { temp: 250 }, scalar_params: { temp: "t_a" } },
        { id: "c_b", label: "WT01-B1", capacity: 80, initial_inventory: 45, potential_min: 0, potential_max: 20, scalars: { temp: 180 }, scalar_params: { temp: "t_b" } },
      ],
      sim_links: [
        { id: "L1", from_compartment: "src", to_compartment: "c_a", conductance: 4.5, one_way: true },
        { id: "L2", from_compartment: "c_a", to_compartment: "c_b", conductance: 3.8, opening_param: "v1_open", one_way: true },
      ],
      component_bindings: [
        { targetKind: "pipelineRef", targetId: "WT01-A", bindings: { compartment_id: "c_a", field_param: "t_a", field_colormap: "thermal", field_min: 20, field_max: 260, field_strength: 0.7 } },
        { targetKind: "componentId", targetId: "v_1", bindings: { link_id: "L2", rotate_param: "v1_open", rotate_axis: "y", rotate_scale_deg: 360 } },
      ],
      scenarios: [
        { id: "shut", label: "Close Gate Valve", param_overrides: { v1_open: 0 } },
      ],
    };

    const merged = mergeUxmlSimOverlay(xml, overlay);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.xml).toContain('profile="UXML-STUDIO-FULL"');
    expect(merged.xml).toContain("WT01-A");

    // Re-import the enriched UXML and verify bindings + live engine simulation
    const imp = await importUxml("WT01_enriched.uxml", new TextEncoder().encode(merged.xml).buffer, { targetSceneUnit: "m" });
    expect(imp.ok).toBe(true);
    if (!imp.ok) return;
    expect(imp.subtree.sim_network?.links.some((l) => l.id === "L2")).toBe(true);
    expect(imp.subtree.nodes.some((n) => n.bindings?.field_param === "t_a")).toBe(true);
    expect(imp.subtree.nodes.some((n) => n.bindings?.rotate_param === "v1_open")).toBe(true);

    // Build a quick SceneIr wrapper and run engine
    const testScene = {
      schema_version: "motion-scene-ir-v1", scene_id: "wt01_enriched", title: "WT01 Enriched", provenance: "EXTERNAL_REFERENCE",
      units: { length: "m", time: "s" }, scope_notice: "Test",
      solver: { fixed_dt_s: 0.016, max_substeps: 4, particle_capacity: 0, rng_seed: 1, duration_s: 16, loop: true },
      params: imp.subtree.params ?? [], rules: imp.subtree.rules ?? [], sim_network: imp.subtree.sim_network, scenarios: imp.subtree.scenarios,
      camera: { position: [5, 4, 8], target: [0, 0, 0], fov_deg: 40, projection: "perspective" },
      cutaway: { enabled: true, axis: "z", offset: 0, invert: false },
      materials: imp.subtree.materials, nodes: imp.subtree.nodes, emitters: [], colliders: [], annotations: [], audio_cues: [], timeline: { tracks: [] },
    };
    const v = validateSceneIr(testScene);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const eng = new TsFallbackEngine(v.scene);
    for (let i = 0; i < 30; i++) eng.step(0.016);
    expect(eng.snapshot().status).toBe("OK");
  });
});
