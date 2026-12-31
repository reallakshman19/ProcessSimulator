import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SceneIr } from "../../src/contracts/ir";
import { validateSceneIr } from "../../src/contracts/validate";
import { importDxf } from "../../src/import/dxfImporter";
import { importGlb } from "../../src/import/glbImporter";
import { importStep } from "../../src/import/stepImporter";
import { compileMacroAssembly, evalMathExpr } from "../../src/macros";
import { TsFallbackEngine } from "../../src/sim/tsFallbackEngine";

const ASSETS_DIR = path.resolve(process.cwd(), "examples", "sample_assets");

function makeBaseScene(): SceneIr {
  return {
    schema_version: "motion-scene-ir-v1",
    scene_id: "unit_base",
    title: "Unit Base",
    provenance: "DEMO_ILLUSTRATIVE_ONLY",
    units: { length: "m", time: "s" },
    scope_notice: "Unit test",
    solver: {
      fixed_dt_s: 0.02,
      max_substeps: 4,
      particle_capacity: 64,
      rng_seed: 42,
      duration_s: 4.0,
      loop: true,
    },
    params: [
      { id: "x", label: "X", unit: "u", value: 2.5, min: 0, max: 10, provenance: "demo_illustrative", control: "slider" },
      { id: "y", label: "Y", unit: "u", value: 0, min: -100, max: 100, provenance: "demo_illustrative", control: "readonly" },
      { id: "valve", label: "V", unit: "frac", value: 0, min: 0, max: 1, provenance: "demo_illustrative", control: "readonly" },
    ],
    rules: [
      { id: "lm", kind: "linear_map", input_param: "x", output_param: "y", in_min: 10, in_max: 0, out_min: 0, out_max: 100 },
      { id: "hy", kind: "threshold_hysteresis", input_param: "x", output_param: "valve", set_high: 8, reset_low: 5, open_time_s: 0.1, close_time_s: 0.1 },
    ],
    camera: { position: [0, 0, 10], target: [0, 0, 0], fov_deg: 40, projection: "perspective" },
    cutaway: { enabled: false, axis: "z", offset: 0, invert: false },
    materials: [{ id: "m1", preset: "steel", color: "#94a3b8", metalness: 0.5, roughness: 0.4, opacity: 1 }],
    nodes: [{ id: "n1", parent_id: null, name: "Box", kind: "box", material_id: "m1", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true }],
    emitters: [],
    colliders: [],
    annotations: [],
    audio_cues: [],
    timeline: { tracks: [] },
  };
}

function readBuffer(filename: string): ArrayBuffer {
  const buf = readFileSync(path.join(ASSETS_DIR, filename));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe("Expression Precedence & Scene Validation Parity", () => {
  it("evaluates unary minus vs exponentiation with standard precedence", () => {
    expect(evalMathExpr("-2 ^ 2", {})).toBe(-4);
    expect(evalMathExpr("(-2) ^ 2", {})).toBe(4);
    expect(evalMathExpr("2 ^ -2", {})).toBeCloseTo(0.25, 9);
  });

  it("rejects multi-node cycles, invalid hysteresis, unknown expr vars, and bad keyframes", () => {
    const base = makeBaseScene();
    expect(validateSceneIr(base).ok).toBe(true);

    const cyc = makeBaseScene();
    cyc.nodes.push({ id: "n2", parent_id: "n1", name: "B", kind: "box", material_id: "m1", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true });
    cyc.nodes[0].parent_id = "n2";
    expect(validateSceneIr(cyc).ok).toBe(false);

    const badHyst = makeBaseScene();
    badHyst.rules[1].reset_low = 9;
    expect(validateSceneIr(badHyst).ok).toBe(false);

    const badExpr = makeBaseScene();
    badExpr.rules.push({ id: "bad", kind: "expr", output_param: "y", expression: "unknown_var + 1" });
    expect(validateSceneIr(badExpr).ok).toBe(false);

    const divExpr = makeBaseScene();
    divExpr.rules.push({ id: "div", kind: "expr", output_param: "y", expression: "10 / x" });
    expect(validateSceneIr(divExpr).ok).toBe(true);

    const badTrack = makeBaseScene();
    badTrack.timeline.tracks.push({
      id: "tr1",
      target: "param.x",
      value_type: "scalar",
      keyframes: [
        { t: 1.0, v: 1.0, ease: "linear" },
        { t: 0.5, v: 2.0, ease: "linear" },
      ],
    });
    expect(validateSceneIr(badTrack).ok).toBe(false);
  });
});

describe("TsFallbackEngine", () => {
  it("handles HALTED_INVALID, inverted linear_map, hysteresis, and overrides across seek", () => {
    const eng = new TsFallbackEngine(makeBaseScene());
    expect(eng.step(-0.1).status).toBe("HALTED_INVALID");
    expect(eng.step(Number.NaN).status).toBe("HALTED_INVALID");

    const f1 = eng.step(0.02);
    expect(f1.status).toBe("OK");
    expect(f1.params.y).toBeCloseTo(75, 6);

    eng.setParamOverride("x", 9.0);
    expect(eng.snapshot().params.x).toBe(9.0);
    eng.seek(1.0);
    expect(eng.snapshot().params.x).toBe(9.0);

    for (let i = 0; i < 10; i++) eng.step(0.02);
    expect(eng.snapshot().params.valve).toBeCloseTo(1, 6);
    eng.setParamOverride("x", 6.0);
    for (let i = 0; i < 10; i++) eng.step(0.02);
    expect(eng.snapshot().params.valve).toBeCloseTo(1, 6);
    eng.setParamOverride("x", 4.0);
    for (let i = 0; i < 10; i++) eng.step(0.02);
    expect(eng.snapshot().params.valve).toBeCloseTo(0, 6);
  });
});

describe("Generic $in.* Sim Macro Substitution", () => {
  it("substitutes arbitrary $in.* expressions in hysteresis thresholds", () => {
    const res = compileMacroAssembly(
      {
        schema_version: "macro-assembly-v1",
        provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
        title: "Custom Hysteresis Test",
        units: { length: "mm" },
        instances: [{ id: "V1", macro_id: "vessel.horizontal@1", inputs: {}, pos_mm: [0, 0, 0] }],
        sim_macros: [
          {
            schema_version: "macro-sim-v1",
            macro_id: "custom.hyst@1",
            title: "Custom Hyst",
            required_sockets: ["inlet"],
            inputs_schema: {
              trip_hi: { type: "number", unit: "bar", min: 1, max: 20, default: 12 },
              trip_lo: { type: "number", unit: "bar", min: 0, max: 19, default: 9 },
            },
            controls: [{ id: "pv", label: "PV", unit: "bar", value: 5, min: 0, max: 20, control: "slider" }],
            states: [{ id: "out", label: "Out", unit: "frac", value: 0, min: 0, max: 1 }],
            rules: [{ id: "r1", kind: "threshold_hysteresis", input_param: "pv", output_param: "out", set_high: "$in.trip_hi" as unknown as number, reset_low: "$in.trip_lo" as unknown as number }],
          },
        ],
        sim_instances: [{ id: "s1", macro_id: "custom.hyst@1", inputs: { trip_hi: 14, trip_lo: 10 }, socket_map: { inlet: "V1.inlet" } }],
      },
      "m"
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.scene.rules[0].set_high).toBe(14);
    expect(res.scene.rules[0].reset_low).toBe(10);
  });
});

describe("Offline CAD Importers (GLB / DXF / STEP)", () => {
  it("imports flanged_nozzle_demo.glb cleanly in meters", async () => {
    const res = await importGlb("flanged_nozzle_demo.glb", readBuffer("flanged_nozzle_demo.glb"), { targetSceneUnit: "m" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.asset.tessellation_status).toBe("EXACT_TRIANGLES");
    expect(res.asset.source_unit).toBe("m");
  });

  it("imports vessel_profile_mm.dxf and fails closed on unitless_test_failclosed.dxf", async () => {
    const okDxf = await importDxf("vessel_profile_mm.dxf", readBuffer("vessel_profile_mm.dxf"), { targetSceneUnit: "m" });
    expect(okDxf.ok).toBe(true);
    if (okDxf.ok) {
      expect(okDxf.asset.source_unit).toBe("mm");
      expect(okDxf.asset.tessellation_status).toBe("WIREFRAME_AND_FACES");
    }

    const failDxf = await importDxf("unitless_test_failclosed.dxf", readBuffer("unitless_test_failclosed.dxf"), { targetSceneUnit: "m" });
    expect(failDxf.ok).toBe(false);
    if (!failDxf.ok) {
      expect(failDxf.needsUnitOverride).toBe(true);
      expect(failDxf.diagnostics[0].code).toBe("DXF_UNIT_MISSING");
    }

    const overrideDxf = await importDxf("unitless_test_failclosed.dxf", readBuffer("unitless_test_failclosed.dxf"), { targetSceneUnit: "m", explicitUnitOverride: "mm" });
    expect(overrideDxf.ok).toBe(true);
  });

  it("imports tank_skeleton_ap242.step honestly without OCCT", async () => {
    const res = await importStep("tank_skeleton_ap242.step", readBuffer("tank_skeleton_ap242.step"), { targetSceneUnit: "m", useLocalOcct: false });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.asset.tessellation_status).toBe("POINT_CLOUD_METADATA_ONLY_NEEDS_OCCT");
    expect(res.asset.source_unit).toBe("mm");
  });
});
