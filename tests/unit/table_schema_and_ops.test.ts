import { describe, expect, it } from "vitest";
import controlValveScene from "../../examples/template_control_valve.scene.json";
import processNetScene from "../../examples/demo_process_network_pid.scene.json";
import type { SceneIr } from "../../src/contracts/ir";
import {
  applyMacroOperationsToScene,
  compileMacroAssembly,
  compileOrApplyMacroJson,
  EXAMPLE_MACRO_ASSEMBLIES,
  TsFallbackEngine,
  TWO_STAGE_BENCHMARKS,
} from "../../src/macros_test_bridge";
import {
  buildAddRowOperation,
  buildDeleteRowOperation,
  buildOperationForCellEdit,
  getColumnsForEntity,
  getRowsForEntity,
  getSingletonSceneRows,
} from "../../src/ui/table/tableSchema";

describe("Extended Macro Schema v14 Parity & Operations", () => {
  it("compiles macro-assembly-v1 with v14 lighting, box cutaway, sim_network, pid, FQN joints, material hatch/edge, reveal/bindings, and operations", () => {
    const res = compileMacroAssembly(
      {
        schema_version: "macro-assembly-v1",
        provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
        title: "Full Capabilities Macro",
        units: { length: "mm" },
        domain_packs: ["process-piping"],
        lighting: { preset: "daylight", sun_azimuth_deg: 60, sun_elevation_deg: 45, crease_edges: true, shadows: true },
        cutaway: { enabled: true, mode: "box", box_min: [-4, -2, -3], box_max: [4, 5, 2], affect_mask: 1 },
        geom_macros: [
          {
            schema_version: "macro-geom-v1",
            macro_id: "test.block@1",
            title: "Block",
            inputs_schema: { h_mm: { type: "number", unit: "mm", min: 200, max: 3000, default: 1000 } },
            materials: [{ id: "m1", preset: "concrete", color: "#cbd5e1", hatch_pattern: "concrete_stipple", edge_outline: true }],
            parts: [
              {
                id: "col",
                op: "box",
                material: "m1",
                clippable: true,
                reveal: { axis: "y", progress: "$in.h_mm / 2000" },
                geom: { width: 500, height: "$in.h_mm", depth: 500 },
              },
            ],
            sockets: { top: { role: "MOUNT", pos: [0, "$in.h_mm", 0], dir: [0, 1, 0], bore_mm: 200 } },
          },
        ],
        instances: [{ id: "B1", macro_id: "test.block@1", inputs: { h_mm: 1200 } }],
        params: [
          { id: "drive_deg", label: "Drive", unit: "deg", value: 15, min: 0, max: 180, provenance: "user_authored", control: "slider" },
          { id: "tank_lvl", label: "Tank Level", unit: "frac", value: 0.4, min: 0, max: 1, provenance: "user_authored", control: "readonly" },
          { id: "valve_op", label: "Valve OP", unit: "x", value: 0.5, min: 0, max: 1, provenance: "user_authored", control: "readonly" },
        ],
        rules: [
          { id: "r_pid", kind: "pid", input_param: "tank_lvl", setpoint: 0.6, output_param: "valve_op", kp: 1.5, ki: 0.4, kd: 0.05, out_min: 0, out_max: 1 },
        ],
        sim_network: {
          compartments: [
            { id: "src", capacity: 100, initial_inventory: 80, is_boundary: true },
            { id: "tank", capacity: 100, initial_inventory: 40, level_param: "tank_lvl" },
          ],
          links: [{ id: "l_in", from_compartment: "src", to_compartment: "tank", conductance: 2.0, opening_param: "valve_op", one_way: true }],
        },
        joints: [{ id: "j_col", kind: "revolute", target_node_id: "B1.col", axis: [0, 1, 0], angle_param: "drive_deg" }],
        scenarios: [{ id: "hi", label: "Rotate High", param_overrides: { drive_deg: 90 } }],
        annotations: [{ id: "a_top", kind: "badge", text: "TOP", anchor: [0, 0, 0], anchor_socket: "B1.top" }],
        operations: [{ op: "patch_node", id: "B1.col", patch: { tags: ["tested:v14"] } }],
      },
      "m"
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.scene.lighting?.preset).toBe("daylight");
    expect(res.scene.cutaway.mode).toBe("box");
    expect(res.scene.materials[0].hatch_pattern).toBe("concrete_stipple");
    expect(res.scene.materials[0].edge_outline).toBe(true);
    const col = res.scene.nodes.find((n) => n.id === "inst_B1_col");
    expect(col?.reveal?.progress).toBeCloseTo(0.6, 5);
    expect(col?.tags).toContain("tested:v14");
    expect(res.scene.joints?.[0]).toMatchObject({ target_node_id: "inst_B1_col" });
    expect(res.scene.sim_network?.compartments.length).toBe(2);
    expect(res.scene.annotations[0].anchor[1]).toBeCloseTo(1.2, 5);
  });

  it("applies macro-operations-v1 on control valve (FV rename, flange height, stem elevation, rename cascade) and preserves ops across macro recompile", () => {
    const valve = controlValveScene as unknown as SceneIr;
    const opsDoc = {
      schema_version: "macro-operations-v1",
      operations: [
        { op: "upsert_annotation", annotation: { ...valve.annotations.find((a) => a.id.includes("fv") || a.text === "FV-401")!, text: "FV-909" } },
        { op: "patch_node", id: "outlet_flange", geom_patch: { height: 0.35 } },
        { op: "shift_keyframes", target: "node.stem_assembly.position", delta_v: [0, 0.5, 0] },
        { op: "rename_node", id: "stem_assembly", new_id: "stem_head_renamed" },
      ],
    };
    const rValve = compileOrApplyMacroJson(opsDoc, valve, "m");
    expect(rValve.ok).toBe(true);
    if (!rValve.ok) return;
    expect(rValve.scene.annotations.some((a) => a.text === "FV-909")).toBe(true);
    expect(rValve.scene.nodes.find((n) => n.id === "outlet_flange")?.geom?.height).toBe(0.35);
    expect(rValve.scene.timeline.tracks.some((t) => t.target === "node.stem_head_renamed.position")).toBe(true);

    // Fail-closed test: deleting in-use material rejects cleanly
    const mId = valve.nodes.find((n) => n.material_id)?.material_id ?? "";
    const bad = applyMacroOperationsToScene(valve, [{ op: "delete_material", id: mId }]);
    expect(bad.ok).toBe(false);

    // On macro-backed scene: coalesced node patch survives subsequent macro input recompilation
    const skidRes = compileMacroAssembly(EXAMPLE_MACRO_ASSEMBLIES.pump_drum_skid.data, "m");
    expect(skidRes.ok).toBe(true);
    if (!skidRes.ok) return;
    const patched = compileOrApplyMacroJson(
      {
        schema_version: "macro-operations-v1",
        operations: [
          { op: "patch_node", id: "inst_V_101_outlet_nozzle", patch: { name: "Custom Vapor Outlet" } },
          { op: "patch_macro_instance", kind: "geom", id: "V-101", inputs: { tan_len_mm: 4200 } },
        ],
      },
      skidRes.scene,
      "m"
    );
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    expect(patched.scene.nodes.find((n) => n.id === "inst_V_101_outlet_nozzle")?.name).toBe("Custom Vapor Outlet");
  });
});

describe("Universal Dynamic Table Schema & Mutations", () => {
  it("exposes dynamic columns and valid operations across all v14 SceneIr collections", () => {
    const netScene = processNetScene as unknown as SceneIr;

    const nodeCols = getColumnsForEntity("nodes", netScene, "default", "cylinder");
    expect(nodeCols.some((c) => c.path === "geom.height")).toBe(true);
    expect(nodeCols.some((c) => c.path === "bindings.reveal_param")).toBe(true);
    expect(nodeCols.some((c) => c.path === "clip_mask")).toBe(true);

    const compCols = getColumnsForEntity("network", netScene, "compartments");
    const linkCols = getColumnsForEntity("network", netScene, "links");
    expect(compCols.some((c) => c.path === "capacity")).toBe(true);
    expect(linkCols.some((c) => c.path === "conductance")).toBe(true);

    const linkRows = getRowsForEntity("network", netScene, "links");
    const condCol = linkCols.find((c) => c.key === "conductance")!;
    const editOp = buildOperationForCellEdit("network", "links", linkRows[0], condCol, 12.5);
    expect(editOp?.op).toBe("upsert_flow_link");

    const addParam = buildAddRowOperation("params", "default", netScene);
    const delComp = buildDeleteRowOperation("network", "compartments", getRowsForEntity("network", netScene, "compartments")[0]);
    expect(addParam?.op).toBe("upsert_param");
    expect(delComp?.op).toBe("delete_compartment");

    const singleton = getSingletonSceneRows(netScene);
    expect(singleton.some((r) => r.path === "cutaway.mode")).toBe(true);
    expect(singleton.some((r) => r.path === "lighting.sun_azimuth_deg")).toBe(true);
    expect(singleton.some((r) => r.path === "lighting.env_intensity")).toBe(true);

    const fluidCols = getColumnsForEntity("nodes", netScene, "default", "fluid_volume");
    expect(fluidCols.some((c) => c.path === "geom.container_shape")).toBe(true);
    expect(fluidCols.some((c) => c.path === "bindings.base_level_param")).toBe(true);
    expect(getColumnsForEntity("fx", netScene, "colliders").some((c) => c.key === "kind")).toBe(true);
    expect(getColumnsForEntity("fx", netScene, "emitters").some((c) => c.key === "style")).toBe(true);
    expect(getColumnsForEntity("annotations", netScene).some((c) => c.key === "route")).toBe(true);
  });

  it("compiles Stage-1 3-phase separator model + Stage-2 kinetics/lighting/camera/ops, auto-syncs storyboard, and triggers PSV relief with bounded particles", () => {
    const { model, operations } = TWO_STAGE_BENCHMARKS.separator_3phase;
    const s1 = compileOrApplyMacroJson(model, null, "m");
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;
    expect(s1.scene.nodes.some((n) => n.id === "inst_SEP_101_water_phase" && n.geom?.container_shape === "cylinder_x")).toBe(true);

    const s2 = compileOrApplyMacroJson(operations, s1.scene, "m");
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;
    expect(s2.scene.storyboard?.length).toBe(4);
    expect(s2.scene.timeline.tracks.some((t) => t.target === "camera.position")).toBe(true);
    expect(s2.scene.timeline.tracks.some((t) => t.target === "camera.target")).toBe(true);
    expect(s2.scene.annotations.some((a) => a.kind === "flow_arrow")).toBe(true);
    expect(s2.scene.annotations.some((a) => a.kind === "pid_link" && a.route === "orthogonal")).toBe(true);
    expect(s2.scene.colliders.some((c) => c.kind === "baffle_deflect")).toBe(true);
    expect(s2.scene.colliders.some((c) => c.kind === "cylinder_contain")).toBe(true);

    const eng = new TsFallbackEngine(s2.scene);
    let maxRelief = 0;
    let frame = eng.step(0.016);
    for (let i = 0; i < 360; i++) {
      frame = eng.step(0.016);
      maxRelief = Math.max(maxRelief, frame.params.relief_lift ?? 0);
    }
    expect(maxRelief).toBeGreaterThan(0.5);
    expect(frame.particle_active_count).toBeGreaterThan(10);
  });
});
