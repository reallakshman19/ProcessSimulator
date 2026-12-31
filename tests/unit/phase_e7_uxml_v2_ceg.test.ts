import { describe, expect, it } from "vitest";
import {
  compileMacroAssemblyV2ToUxml,
  importUxml,
  metadataRegistry,
  parseUxmlXml,
  sceneIrToUxml,
  TsFallbackEngine,
  validateSceneIr,
} from "../../src/macros_test_bridge";

// Faithful condensed fixture matching the user's CEG WT01_C2.uxml payload (Z-up, 3 pipelines, WN flanges, gasket, gate valve, tee, olet, compound supports, insulation)
function buildCegWt01FixtureXml(): string {
  const esc = (o: unknown) => JSON.stringify(o).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const comps = [
    {
      id: "pipe_a1", type: "PIPE", normalizedType: "PIPE", pipelineRef: "WT01-A", bore: 200, sizeRaw: "200",
      rawAttributes: { "TEMPERATURE-1": 250, "PRESSURE-1": 1500, "PIPING-CLASS": "CS150-A106B", MATERIAL: "A106-B", SCHEDULE: "40", "INSULATION-SPEC": "MINERAL-WOOL", "INSULATION-THICKNESS": 50, FLUID: "Water", "CATALOGUE-RECORD-ID": "PIPE|NPS8|SCH40", ORIENTATION: "HORIZONTAL" },
      derived: { engineeringGeometry: { odMm: 219.1, wallThicknessMm: 8.18 }, dimensions: { odMm: 219.1, wallThicknessMm: 8.18 } },
    },
    {
      id: "pipe_vert", type: "PIPE", normalizedType: "PIPE", pipelineRef: "WT01-A", bore: 200, sizeRaw: "200",
      rawAttributes: { "TEMPERATURE-1": 250, "PRESSURE-1": 1500, "INSULATION-THICKNESS": 50, FLUID: "Water", ORIENTATION: "VERTICAL" },
      derived: { engineeringGeometry: { odMm: 219.1, wallThicknessMm: 8.18 } },
    },
    {
      id: "asm1:INLET_FLANGE", type: "FLANGE", normalizedType: "FLANGE", pipelineRef: "WT01-A", bore: 200, sizeRaw: "200",
      rawAttributes: { SUBTYPE: "WN", "ASSEMBLY-ID": "asm1", "ASSEMBLY-ROLE": "INLET_FLANGE", "ASSEMBLY-KIND": "FLANGED_VALVE", "DRY-MASS-KG": 17.7, "CATALOGUE-RECORD-ID": "FLANGE|WN|NPS8|CL150|METRIC" },
      derived: { engineeringGeometry: { flangeOdMm: 345, flangeThicknessMm: 27, flangeHubBaseOdMm: 246, flangeHubEndOdMm: 219.1, flangeMatingFace: "EP2" } },
    },
    {
      id: "asm1:INLET_GASKET", type: "GASKET", normalizedType: "GASKET", pipelineRef: "WT01-A", bore: 200, sizeRaw: "200",
      rawAttributes: { SUBTYPE: "SPIRAL_WOUND", "ASSEMBLY-ID": "asm1", "ASSEMBLY-ROLE": "INLET_GASKET", "DRY-MASS-KG": 0.434 },
      derived: { engineeringGeometry: { gasketOdMm: 279.4, gasketThicknessMm: 3.2 } },
    },
    {
      id: "asm1:VALVE", type: "VALVE", normalizedType: "VALVE", pipelineRef: "WT01-A", bore: 200, sizeRaw: "200",
      rawAttributes: { SUBTYPE: "GATE", "ASSEMBLY-ID": "asm1", "ASSEMBLY-ROLE": "VALVE", "DRY-MASS-KG": 144, "CATALOGUE-RECORD-ID": "VALVE|GATE|FLANGED|NPS8|CL150|RF" },
      derived: { engineeringGeometry: { faceToFaceMm: 292, valveOverallHeightMm: 960, valveHandwheelDiaMm: 350 } },
    },
    {
      id: "T1", type: "TEE", normalizedType: "TEE", pipelineRef: "WT01-A", bore: 200, branchBore: 150, sizeRaw: "NPS8",
      rawAttributes: { "TEMPERATURE-1": 250, "PRESSURE-1": 1500 },
      derived: { engineeringGeometry: { odMm: 219.1, branchOdMm: 168.3 } },
    },
    {
      id: "OLET1", type: "OLET", normalizedType: "OLET", pipelineRef: "WT01-A", bore: 50, sizeRaw: "50",
      rawAttributes: { SUBTYPE: "WELDOLET", "DRY-MASS-KG": 0.79 },
      derived: {
        engineeringGeometry: { oletOdMm: 88.9, oletHeightMm: 38.1 },
        engineeringOutletHost: { hostComponentId: "pipe_vert", centerlinePointMm: { x: 3000, y: 0, z: 2500 } },
      },
    },
    {
      id: "pipe_b1", type: "PIPE", normalizedType: "PIPE", pipelineRef: "WT01-B1", bore: 150, sizeRaw: "150",
      rawAttributes: { "TEMPERATURE-1": 180, "PRESSURE-1": 1500, "INSULATION-THICKNESS": 50, FLUID: "Water", ORIENTATION: "HORIZONTAL" },
      derived: { engineeringGeometry: { odMm: 168.3, wallThicknessMm: 7.11 } },
    },
    {
      id: "S-05", type: "SUPPORT", normalizedType: "SUPPORT", pipelineRef: "WT01-B1", bore: 150, sizeRaw: "NPS6",
      normalized: { type: "SUPPORT", supportKind: "REST" },
      rawAttributes: { "SUPPORT-KIND": "REST", "ENGINEERING-RESTRAINTS": JSON.stringify([{ kind: "REST", frame: "GLOBAL", direction: "Z", unilateral: true }, { kind: "GUIDE", frame: "PIPE", direction: "LATERAL", gap: 3 }]) },
    },
  ];
  const anchors = [
    { id: "a1", componentId: "pipe_a1", role: "EP1", point: { x: 0, y: 0, z: 1000 } },
    { id: "a2", componentId: "pipe_a1", role: "EP2", point: { x: 750.8, y: 0, z: 1000 } },
    { id: "a3", componentId: "pipe_vert", role: "EP1", point: { x: 3000, y: 0, z: 1000 } },
    { id: "a4", componentId: "pipe_vert", role: "EP2", point: { x: 3000, y: 0, z: 4000 } },
    { id: "f1", componentId: "asm1:INLET_FLANGE", role: "EP1", point: { x: 750.8, y: 0, z: 1000 } },
    { id: "f2", componentId: "asm1:INLET_FLANGE", role: "EP2", point: { x: 850.8, y: 0, z: 1000 } },
    { id: "g1", componentId: "asm1:INLET_GASKET", role: "EP1", point: { x: 850.8, y: 0, z: 1000 } },
    { id: "g2", componentId: "asm1:INLET_GASKET", role: "EP2", point: { x: 854.0, y: 0, z: 1000 } },
    { id: "v1", componentId: "asm1:VALVE", role: "EP1", point: { x: 854.0, y: 0, z: 1000 } },
    { id: "v2", componentId: "asm1:VALVE", role: "EP2", point: { x: 1146.0, y: 0, z: 1000 } },
    { id: "t1", componentId: "T1", role: "EP1", point: { x: 3000, y: 2822, z: 4000 } },
    { id: "t2", componentId: "T1", role: "CP", point: { x: 3000, y: 3000, z: 4000 } },
    { id: "t3", componentId: "T1", role: "EP2", point: { x: 3000, y: 3178, z: 4000 } },
    { id: "t4", componentId: "T1", role: "BP", point: { x: 3168, y: 3000, z: 4000 } },
    { id: "o1", componentId: "OLET1", role: "EP2", point: { x: 3000, y: 0, z: 2410 } },
    { id: "b1", componentId: "pipe_b1", role: "EP1", point: { x: 3168, y: 3000, z: 4000 } },
    { id: "b2", componentId: "pipe_b1", role: "EP2", point: { x: 7000, y: 3000, z: 4000 } },
    { id: "s5", componentId: "S-05", role: "SUPPORT_POINT", point: { x: 5000, y: 3000, z: 4000 } },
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

describe("Phase E7 Part 1 (v0.21): High-Fidelity CEG Importer, Metadata Sidecar, MacroAssemblyV2 & UXML-STUDIO-FULL Round-Trip", () => {
  it("imports CEG WT01_C2 payload with Z-Up conversion, revolve WN flange, grouped flanged valve, tee branch, olet, cladding, metadata sidecar & auto-thermal sim", async () => {
    metadataRegistry.clear();
    const xml = buildCegWt01FixtureXml();
    const parsed = parseUxmlXml(xml);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.graph.units.upAxis).toBe("Z_UP");

    const buf = new TextEncoder().encode(xml).buffer;
    const res = await importUxml("WT01_C2.uxml", buf, { targetSceneUnit: "m" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { nodes, sim_network, params, scenarios } = res.subtree;
    // Verify high-fidelity geometry kinds: revolve_profile flange, insulation cladding, tee branch, olet, gasket, valve handwheel
    expect(nodes.some((n) => n.kind === "revolve_profile")).toBe(true);
    expect(nodes.some((n) => n.tags?.includes("layer:insulation"))).toBe(true);
    expect(nodes.some((n) => n.name.includes("Branch"))).toBe(true);
    expect(nodes.some((n) => n.tags?.includes("uxml:olet"))).toBe(true);
    expect(nodes.some((n) => n.tags?.includes("uxml:gasket"))).toBe(true);
    expect(nodes.some((n) => n.name.includes("FLANGED_VALVE"))).toBe(true);

    // Verify metadata sidecar preserves CEG catalogue provenance & compound support restraints
    const valveMeta = metadataRegistry.getByComponentId("asm1:VALVE");
    expect(valveMeta?.catalogueRecordId).toBe("VALVE|GATE|FLANGED|NPS8|CL150|RF");
    expect(valveMeta?.dryMassKg).toBe(144);
    const supMeta = metadataRegistry.getByComponentId("S-05");
    expect(supMeta?.supportRestraints?.length).toBe(2);

    // Verify auto-synthesized thermal/flow network (WT01-A 250 C -> WT01-B1 180 C + gate valve throttle)
    expect(sim_network?.compartments.some((c) => c.id === "line_WT01_A")).toBe(true);
    expect(sim_network?.compartments.some((c) => c.id === "line_WT01_B1")).toBe(true);
    expect(params?.some((p) => p.id === "ux_valve_1_open")).toBe(true);
    expect(scenarios?.some((s) => s.id === "ux_valve_shut")).toBe(true);
  });

  it("compiles MacroAssemblyV2 (relative placement + sim_template + pid_loops + scenarios) to UXML-STUDIO-FULL and round-trips losslessly", async () => {
    const macroV2 = {
      schema_version: "macro-assembly-v2",
      title: "AI Chat HX PID Skid",
      units: { length: "mm" },
      instances: [
        { id: "P-101", macro_id: "pump.centrifugal@1", pos_mm: [-3800, 0, 0] },
        { id: "E-101", macro_id: "hx.shell_tube@1", place: { relative_to: "P-101", offset_mm: [4200, 600, 0] } },
        { id: "FCV-101", macro_id: "valve.control_globe@1", place: { relative_to: "E-101", offset_mm: [-2200, -1400, 0] } },
      ],
      socket_routes: [
        { line_no: "HOT-101", route_kind: "insulated_pipe", from_socket: "P-101.discharge", to_socket: "E-101.shell_in", od_mm: 219.1 },
        { line_no: "CW-102", from_socket: "FCV-101.outlet", to_socket: "E-101.tube_in", od_mm: 168.3 },
      ],
      pid_loops: [
        { id: "TIC-101", measure: "E-101:shell_side.temp", setpoint: 55, manipulate: "FCV-101.opening", reverse_acting: true },
      ],
      scenarios: [
        { id: "cw_trip", label: "CW Trip!", icon: "🚨", overrides: { "FCV-101.health": 0.05 } },
      ],
      animation_hints: { cutaway_axis: "z", duration_s: 16 },
    };

    const compiled = compileMacroAssemblyV2ToUxml(macroV2, "m");
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    // Verify compiled SceneIr has heat_transfer wall, PID rule, and scenario
    expect(compiled.scene.sim_network?.links.some((l) => l.kind === "heat_transfer")).toBe(true);
    expect(compiled.scene.rules.some((r) => r.kind === "pid")).toBe(true);
    expect(compiled.scene.scenarios?.some((s) => s.id === "cw_trip")).toBe(true);
    expect(compiled.uxmlXml).toContain('profile="UXML-STUDIO-FULL"');
    expect(compiled.uxmlXml).toContain("<MacroAssembly");

    // Round-trip: import the emitted UXML-STUDIO-FULL XML back into a SceneIr and step engine
    const reimp = await importUxml("ai_hx_skid.uxml", new TextEncoder().encode(compiled.uxmlXml).buffer, { targetSceneUnit: "m" });
    expect(reimp.ok).toBe(true);
    if (!reimp.ok || !reimp.subtree.fullScene) return;

    const v = validateSceneIr(reimp.subtree.fullScene);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.scene.nodes.length).toBe(compiled.scene.nodes.length);
    expect(v.scene.rules.length).toBe(compiled.scene.rules.length);

    const eng = new TsFallbackEngine(v.scene);
    for (let i = 0; i < 20; i++) eng.step(0.016);
    expect(eng.snapshot().status).toBe("OK");

    // Verify direct sceneIrToUxml export preserves schemaVersion="uxml-scene-v2"
    const xml2 = sceneIrToUxml(v.scene);
    expect(xml2).toContain('schemaVersion="uxml-scene-v2"');
  });
});
