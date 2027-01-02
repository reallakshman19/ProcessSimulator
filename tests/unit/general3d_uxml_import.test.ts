import { describe, expect, it } from "vitest";
import { validateSceneIr } from "../../src/contracts/validate";
import { mergeOverlay } from "../../src/import/uxml/mergeOverlay.mjs";
import { readUxmlDocument, toUxmlXml } from "../../src/import/uxml/uxmlDocument.mjs";
import { importUxml } from "../../src/import/uxml/uxmlToSceneIr";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";

const toArrayBuffer = (text: string): ArrayBuffer => {
  const bytes = new TextEncoder().encode(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

function makeGeneral3dSampleUxml(): string {
  const mkShape = (id: string, name: string, material: string, solidRecord: Record<string, unknown>) => ({
    id,
    type: "SHAPE",
    name,
    pipelineRef: "GENERAL-3D",
    rawAttributes: {
      NAME: name,
      MATERIAL: material,
      "ENGINEERING-GEOMETRY": JSON.stringify({ kind: solidRecord.kind, solidRecord }),
    },
    derived: {
      engineeringGeometry: { kind: solidRecord.kind, solidRecord },
    },
  });

  const graph = {
    schemaVersion: "uxml-topology-v1",
    profile: "UXML-TOPOLOGY-FULL",
    header: { name: "g3d_unit_sample", workspace: "general-3d" },
    units: { coordinates: "mm", upAxis: "Z_UP", bore: "mm", length: "mm", pressure: "barg", temperature: "C" },
    adapter: { name: "2.5_editor" },
    sources: [],
    mappings: [],
    pipelines: [{ id: "GENERAL-3D", ref: "GENERAL-3D" }],
    components: [
      mkShape("g_wall", "Baffle Wall", "Dark process steel", {
        kind: "WALL",
        origin: { x: -2000, y: -600, z: -500 },
        xAxis: { x: 0, y: 1, z: 0 },
        zAxis: { x: 0, y: 0, z: 1 },
        lengthMm: 1200,
        heightMm: 1000,
        thicknessMm: 100,
        openings: [{ alongMm: 300, sillMm: 150, widthMm: 300, heightMm: 250 }],
      }),
      mkShape("g_slab", "Skid Slab", "Concrete", {
        kind: "SLAB",
        origin: { x: 0, y: 0, z: -1500 },
        xAxis: { x: 1, y: 0, z: 0 },
        zAxis: { x: 0, y: 0, z: 1 },
        heightMm: 150,
        outline: [[-3000, -1000], [3000, -1000], [3000, 1000], [-3000, 1000]],
      }),
      mkShape("g_ext", "Drum Shell", "Vessel shell", {
        kind: "EXTRUSION",
        origin: { x: -2500, y: 0, z: 0 },
        xAxis: { x: 0, y: 1, z: 0 },
        zAxis: { x: 1, y: 0, z: 0 },
        heightMm: 5000,
        outline: [[-1000, -1000], [1000, -1000], [1000, 1000], [-1000, 1000]],
        holes: [[[-800, -800], [800, -800], [800, 800], [-800, 800]]],
      }),
      mkShape("g_rev", "Left Dished Head", "Vessel shell", {
        kind: "REVOLVE",
        origin: { x: -2500, y: 0, z: 0 },
        xAxis: { x: 0, y: 1, z: 0 },
        zAxis: { x: -1, y: 0, z: 0 },
        profile: [[0, 650], [950, 400], [1000, 0]],
        phiStartDeg: -120,
        phiLengthDeg: 260,
        segments: 24,
      }),
      mkShape("g_tube", "Water Outlet Elbow", "Dark process steel", {
        kind: "TUBE",
        origin: { x: 0, y: 0, z: 0 },
        xAxis: { x: 1, y: 0, z: 0 },
        zAxis: { x: 0, y: 0, z: 1 },
        path: [[800, 0, -1000], [800, 0, -1600], [-500, 0, -1600]],
        radiusMm: 110,
        bendRadiusMm: 220,
        cornerMode: "fillet_elbow",
      }),
      mkShape("g_coil", "PSV Helical Spring", "Process amber", {
        kind: "COIL",
        origin: { x: 900, y: 0, z: 1500 },
        xAxis: { x: 1, y: 0, z: 0 },
        zAxis: { x: 0, y: 0, z: 1 },
        radiusMm: 150,
        wireRadiusMm: 24,
        heightMm: 500,
        turns: 6,
      }),
      mkShape("g_mesh", "Demister Pad", "Demister mesh", {
        kind: "MESH_GRID",
        origin: { x: 2000, y: 0, z: 250 },
        xAxis: { x: 1, y: 0, z: 0 },
        zAxis: { x: 0, y: 0, z: 1 },
        widthMm: 450,
        depthMm: 1200,
        heightMm: 700,
      }),
      {
        id: "st_inlet",
        type: "STEEL-MEMBER",
        name: "Inlet Nozzle",
        pipelineRef: "GENERAL-3D",
        rawAttributes: { "STEEL-SECTION": "CHS 323.9x10", "STEEL-MARK": "N-IN", MATERIAL: "Brushed steel" },
        derived: { sectionRef: "CHS 323.9x10" },
      },
      {
        id: "st_beam",
        type: "STEEL-MEMBER",
        name: "Saddle Tie",
        pipelineRef: "GENERAL-3D",
        rawAttributes: { "STEEL-SECTION": "SHS 200x200x10", "STEEL-MARK": "SB-1" },
        derived: { sectionRef: "SHS 200x200x10" },
      },
    ],
    anchors: [
      { componentId: "st_inlet", role: "EP1", point: { x: -3800, y: 0, z: 0 } },
      { componentId: "st_inlet", role: "EP2", point: { x: -2500, y: 0, z: 0 } },
      { componentId: "st_beam", role: "EP1", point: { x: -1800, y: -900, z: -1350 } },
      { componentId: "st_beam", role: "EP2", point: { x: -1800, y: 900, z: -1350 } },
    ],
    ports: [],
    segments: [],
    supports: [],
    topologyHints: [],
    rayEvidence: [],
    lossContract: [],
    diagnostics: [],
  };

  return toUxmlXml(graph);
}

describe("General 3D UXML Importer & Studio Overlay Integration", () => {
  it("imports every General 3D SHAPE kind and STEEL-MEMBER without UNKNOWN_PROXY fallbacks", async () => {
    const xml = makeGeneral3dSampleUxml();
    const res = await importUxml("g3d_unit_sample.uxml", toArrayBuffer(xml), { targetSceneUnit: "m" });
    expect(res.ok).toBe(true);
    expect(res.diagnostics.filter((d) => d.code === "UXML_UNKNOWN_ENTITY_PROXY")).toEqual([]);

    const nodes = res.subtree!.nodes;
    const byComp = (cid: string) => nodes.find((n) => n.id.startsWith(`ux_${cid}_`))!;
    expect(byComp("g_wall").kind).toBe("extrude_profile");
    expect(byComp("g_slab").kind).toBe("extrude_profile");
    expect(byComp("g_ext").kind).toBe("extrude_profile");
    expect(byComp("g_rev").kind).toBe("revolve_profile");
    expect(byComp("g_tube").kind).toBe("tube");
    expect(byComp("g_coil").kind).toBe("coil");
    expect(byComp("g_mesh").kind).toBe("mesh_grid");
    expect(byComp("st_inlet").kind).toBe("cylinder");
    expect(byComp("st_beam").kind).toBe("box");

    // Preserve authored separator origin at (0, 0, 0) instead of recentering
    expect(byComp("g_slab").position[1]).toBeCloseTo(-1.65, 2);

    // Check REVOLVE phiStartDeg & phiLengthDeg and COIL wire_radius
    const rev = byComp("g_rev");
    expect(rev.geom?.phi_start_deg).toBe(-120);
    expect(rev.geom?.phi_length_deg).toBe(260);
    const coil = byComp("g_coil");
    expect(coil.geom?.wire_radius).toBeCloseTo(0.024, 3);
  });

  it("merges full UXML Studio overlay layers over General 3D UXML and steps cleanly in TsFallbackEngine", async () => {
    const baseGraph = readUxmlDocument(makeGeneral3dSampleUxml());
    const overlay = {
      schema_version: "uxml-sim-overlay-v1",
      title: "G3D Separator Overlay Test",
      preserve_origin: true,
      solver: { fixed_dt_s: 0.02, max_substeps: 4, particle_capacity: 256, rng_seed: 7, duration_s: 6, loop: true },
      materials: [{ id: "m_water", preset: "fluid", color: "#0284c7", metalness: 0.05, roughness: 0.14, opacity: 0.86, wave_amp: 0.05, wave_speed: 1.5 }],
      extra_nodes: [
        {
          id: "water_vol",
          parent_id: null,
          name: "Water Phase",
          kind: "fluid_volume",
          material_id: "m_water",
          position: [0, 0, 0],
          rotation_deg: [0, 0, 0],
          scale: [1, 1, 1],
          visible: true,
          geom: { container_shape: "cylinder_x", vessel_radius: 0.98, tan_half_len: 2.4, width: 4.8, bottom_frac: 0.02, top_frac: 0.35, meniscus_color: "#bae6fd" },
          bindings: { fill_param: "water_level" },
        },
      ],
      params: [
        { id: "water_level", label: "Water Level", unit: "frac", value: 0.3, min: 0.1, max: 0.7, provenance: "demo_illustrative", control: "slider" },
        { id: "pressure", label: "Pressure", unit: "bar", value: 5.5, min: 1, max: 20, provenance: "demo_illustrative", control: "readonly" },
        { id: "relief_lift", label: "Relief Lift", unit: "frac", value: 0, min: 0, max: 1, provenance: "demo_illustrative", control: "readonly" },
      ],
      rules: [
        { id: "r_psv", kind: "threshold_hysteresis", input_param: "pressure", output_param: "relief_lift", set_high: 11.5, reset_low: 9.0, open_time_s: 0.15, close_time_s: 0.35 },
      ],
      component_bindings: [
        { targetKind: "componentId", targetId: "g_coil", bindings: { compress_param: "relief_lift" } },
        { targetKind: "componentId", targetId: "g_wall", hide: true },
      ],
      emitters: [
        { id: "em_feed", origin: [-3.0, 0, 0], direction: [1, 0, 0], spread_deg: 18, speed_min: 3.5, speed_max: 5.0, rate_per_s: 30, life_s: 1.5, size: 0.06, phase_id: 0, color: "#0ea5e9", gravity: [0, -3.5, 0], drag: 0.25 },
      ],
      colliders: [
        { id: "c_baffle", kind: "baffle_deflect", center: [-2.0, 0, 0], half_extents: [0.1, 0.9, 0.9], restitution: 0.45 },
      ],
      annotations: [
        { id: "ann_pid", kind: "pid_link", text: "LC", route: "orthogonal", color: "#38bdf8", anchor: [0, -0.4, 0], anchor_end: [0.8, -1.6, 0] },
      ],
      storyboard: [
        { id: "s1", title: "Inlet", start_s: 0, end_s: 3, camera_position: [-2, 0.5, 6], camera_target: [-1.5, 0, 0], fov_deg: 38, ease: "smoothstep" },
        { id: "s2", title: "PSV", start_s: 3, end_s: 6, camera_position: [1, 1.5, 5], camera_target: [0.9, 1.2, 0], fov_deg: 38, ease: "smoothstep" },
      ],
      timeline_tracks: [
        { id: "tr_press", target: "param.pressure", value_type: "scalar", keyframes: [{ t: 0, v: 6, ease: "linear" }, { t: 3.5, v: 13.5, ease: "smoothstep" }, { t: 5.5, v: 7, ease: "smoothstep" }] },
      ],
      audio_cues: [
        { id: "aud_psv", kind: "noise_hiss", param_id: "relief_lift", min_val: 0.1, max_val: 1, gain: 0.15 },
      ],
    };

    const merged = mergeOverlay(baseGraph, overlay);
    expect(merged.schemaVersion).toBe("uxml-scene-v2");
    expect(merged.profile).toBe("UXML-STUDIO-FULL");

    const xml = toUxmlXml(merged);
    const res = await importUxml("g3d_merged.uxml", toArrayBuffer(xml), { targetSceneUnit: "m" });
    expect(res.ok).toBe(true);
    expect(res.diagnostics.filter((d) => d.severity === "error")).toHaveLength(0);
    const scene = res.subtree!.fullScene!;
    expect(scene).toBeDefined();
    expect(scene.nodes.find((n) => n.id.startsWith("ux_g_wall_"))?.visible).toBe(false);
    expect(scene.nodes.some((n) => n.id === "water_vol")).toBe(true);
    expect(scene.nodes.find((n) => n.id.startsWith("ux_g_coil_"))?.bindings?.compress_param).toBe("relief_lift");
    expect(scene.storyboard?.length).toBe(2);
    expect(validateSceneIr(scene).ok).toBe(true);

    const eng = new TsFallbackEngine(scene);
    let maxLift = 0;
    let maxParticles = 0;
    for (let i = 0; i < 250; i++) {
      const f = eng.step(0.02);
      maxLift = Math.max(maxLift, f.params.relief_lift ?? 0);
      maxParticles = Math.max(maxParticles, f.particle_active_count);
    }
    expect(maxLift).toBeGreaterThan(0.8);
    expect(maxParticles).toBeGreaterThan(5);
  });
});
