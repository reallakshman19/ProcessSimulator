import { CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE } from "../contracts/ir";
import { escapeCsvCell } from "./declarativeExporters";
import type { DomainPackV2 } from "./types";

import archCutawayIr from "../../examples/demo_arch_cutaway_studio.scene.json";
import archThermalHvac from "../../examples/demo_arch_thermal_hvac_smoke.scene.json";

const ARCH_CUTAWAY_BUILDING_MACRO: Record<string, unknown> = {
  schema_version: "macro-assembly-v1",
  provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
  title: "2-Story Architectural Cutaway (Instanced Columns + HVAC Duct)",
  units: { length: "mm" },
  instances: [
    { id: "L1", name: "Ground Floor Bay", macro_id: "arch.room_bay@1", inputs: { width_mm: 7200, depth_mm: 5200, height_mm: 3400, slab_t_mm: 260, wall_t_mm: 240 }, pos_mm: [0, -1700, 0] },
    { id: "L2", name: "Second Floor Bay", macro_id: "arch.room_bay@1", inputs: { width_mm: 7200, depth_mm: 5200, height_mm: 3400, slab_t_mm: 240, wall_t_mm: 220 }, attach: { my_socket: "stack_base", to_socket: "L1.stack_top" } },
    { id: "COLS-F", name: "Front Column Grid", macro_id: "arch.column_grid@1", inputs: { count: 4, spacing_mm: 2200, height_mm: 6800, col_w_mm: 320 }, pos_mm: [0, -1700, 2400] },
    { id: "STAIR-1", name: "Feature Stair Flight", macro_id: "arch.stair_flight@1", inputs: { steps: 12, width_mm: 1200, rise_mm: 185, tread_mm: 280 }, pos_mm: [-2200, -1440, 600] },
  ],
  socket_routes: [
    { line_no: "HVAC-SUP-01", route_kind: "duct_rect", from_socket: "L1.hvac_supply", to_socket: "L2.hvac_return", od_mm: 360, width_mm: 420, height_mm: 260, stub_mm: 450 },
    { line_no: "BEAM-TOP-01", route_kind: "structural_member", from_socket: "COLS-F.beam_left", to_socket: "COLS-F.beam_right", od_mm: 300, width_mm: 320, height_mm: 360 },
  ],
  sim_instances: [{ id: "sim_hvac", macro_id: "sim.arch_hvac_airflow@1", inputs: { nominal_cfm: 1.1 }, socket_map: { supply: "L1.hvac_supply", return_vent: "L2.hvac_return" } }],
  animation_hints: { cutaway_axis: "z", storyboard_preset: "explainer_3shot", duration_s: 12.0 },
};

export const ARCHITECTURE_PACK: DomainPackV2 = {
  id: "architecture",
  version: "1.9.0",
  label: "Architecture & Building Cutaways",
  icon: "🏛️",
  description: "Parametric structural bays, instanced column grids, stair flights, punched window facades, HVAC duct routing, selective clip masks, and thermal zone analysis.",
  audiences: ["studio", "architect", "kids"],
  routeKinds: ["duct_rect", "structural_member"],
  geomMacros: [
    {
      schema_version: "macro-geom-v1", macro_id: "arch.room_bay@1", title: "Architectural Structural Bay (Slab + Punched Facade + Glazing)", uxml_type: "ARCH_BAY",
      inputs_schema: { width_mm: { type: "number", label: "Bay Width", unit: "mm", min: 2000, max: 16000, step: 250, default: 6000 }, depth_mm: { type: "number", label: "Bay Depth", unit: "mm", min: 2000, max: 16000, step: 250, default: 4800 }, height_mm: { type: "number", label: "Floor-to-Floor", unit: "mm", min: 2400, max: 6000, step: 100, default: 3400 }, slab_t_mm: { type: "number", label: "Slab Thickness", unit: "mm", min: 120, max: 500, step: 20, default: 240 }, wall_t_mm: { type: "number", label: "Wall Thickness", unit: "mm", min: 100, max: 450, step: 20, default: 220 } },
      materials: [{ id: "concrete", preset: "concrete", color: "#cbd5e1", metalness: 0.06, roughness: 0.86, opacity: 1.0, edge_outline: true }, { id: "plaster", preset: "plaster", color: "#e2e8f0", metalness: 0.02, roughness: 0.9, opacity: 1.0, edge_outline: true }, { id: "glazing", preset: "glass", color: "#38bdf8", metalness: 0.1, roughness: 0.12, opacity: 0.28 }],
      parts: [
        { id: "floor_slab", name: "Floor Slab", op: "box", material: "concrete", clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["layer:slab"], pos: [0, "$in.slab_t_mm * 0.5", 0], explode: [0, -600, 0], geom: { width: "$in.width_mm", height: "$in.slab_t_mm", depth: "$in.depth_mm" } },
        { id: "back_wall", name: "Punched Rear Wall", op: "extrude_profile", material: "plaster", clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["layer:walls"], pos: [0, "$in.slab_t_mm", "-$in.depth_mm * 0.5"], explode: [0, 0, -900], geom: { depth: "$in.wall_t_mm", shape: [["-$in.width_mm * 0.5", 0], ["$in.width_mm * 0.5", 0], ["$in.width_mm * 0.5", "$in.height_mm - $in.slab_t_mm"], ["-$in.width_mm * 0.5", "$in.height_mm - $in.slab_t_mm"]], holes: [[["-$in.width_mm * 0.28", 900], ["$in.width_mm * 0.28", 900], ["$in.width_mm * 0.28", "$in.height_mm - 700"], ["-$in.width_mm * 0.28", "$in.height_mm - 700"]]] } },
        { id: "left_wall", name: "Side Shear Wall", op: "box", material: "plaster", clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["layer:walls"], pos: ["-$in.width_mm * 0.5 + $in.wall_t_mm * 0.5", "$in.slab_t_mm + ($in.height_mm - $in.slab_t_mm) * 0.5", 0], explode: [-800, 0, 0], geom: { width: "$in.wall_t_mm", height: "$in.height_mm - $in.slab_t_mm", depth: "$in.depth_mm" } },
        { id: "window_glass", name: "Glazing Pane", op: "box", material: "glazing", clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["layer:glazing"], pos: [0, "($in.height_mm + 200) * 0.5", "-$in.depth_mm * 0.5 + $in.wall_t_mm * 0.5"], geom: { width: "$in.width_mm * 0.56", height: "$in.height_mm - 1600", depth: 40 } },
      ],
      sockets: { stack_top: { role: "FLOOR_STACK", pos: [0, "$in.height_mm", 0], dir: [0, 1, 0], bore_mm: 300 }, stack_base: { role: "FLOOR_STACK", pos: [0, 0, 0], dir: [0, -1, 0], bore_mm: 300 }, hvac_supply: { role: "DUCT", pos: ["-$in.width_mm * 0.42", "$in.height_mm - 450", 0], dir: [-1, 0, 0], bore_mm: 360 }, hvac_return: { role: "DUCT", pos: ["$in.width_mm * 0.42", "$in.height_mm - 450", 0], dir: [1, 0, 0], bore_mm: 360 } },
    },
    {
      schema_version: "macro-geom-v1", macro_id: "arch.column_grid@1", title: "Instanced Structural Column Row", uxml_type: "ARCH_COLUMNS",
      inputs_schema: { count: { type: "integer", label: "Column Count", unit: "ea", min: 2, max: 32, default: 4 }, spacing_mm: { type: "number", label: "Bay Spacing", unit: "mm", min: 1200, max: 12000, default: 2000 }, height_mm: { type: "number", label: "Column Height", unit: "mm", min: 2000, max: 12000, default: 3400 }, col_w_mm: { type: "number", label: "Column Width", unit: "mm", min: 150, max: 900, default: 320 } },
      materials: [{ id: "col", preset: "concrete", color: "#94a3b8", metalness: 0.1, roughness: 0.78, opacity: 1.0, edge_outline: true }],
      parts: [{ id: "col", name: "Structural Column", op: "box", material: "col", clippable: true, instanced: true, clip_mask: CLIP_MASK_STRUCTURE, tags: ["layer:structure"], pos: ["-($in.count - 1) * $in.spacing_mm * 0.5", "$in.height_mm * 0.5", 0], repeat: { mode: "linear", count: "$in.count", step_pos: ["$in.spacing_mm", 0, 0] }, geom: { width: "$in.col_w_mm", height: "$in.height_mm", depth: "$in.col_w_mm" } }],
      sockets: { beam_left: { role: "STRUCTURAL", pos: ["-($in.count - 1) * $in.spacing_mm * 0.5", "$in.height_mm", 0], dir: [-1, 0, 0], bore_mm: 280 }, beam_right: { role: "STRUCTURAL", pos: ["($in.count - 1) * $in.spacing_mm * 0.5", "$in.height_mm", 0], dir: [1, 0, 0], bore_mm: 280 } },
    },
    {
      schema_version: "macro-geom-v1", macro_id: "arch.stair_flight@1", title: "Instanced Straight Stair Flight", uxml_type: "ARCH_STAIR",
      inputs_schema: { steps: { type: "integer", label: "Step Count", unit: "ea", min: 4, max: 24, default: 12 }, width_mm: { type: "number", label: "Stair Width", unit: "mm", min: 800, max: 3000, default: 1200 }, rise_mm: { type: "number", label: "Riser Height", unit: "mm", min: 140, max: 220, default: 180 }, tread_mm: { type: "number", label: "Tread Depth", unit: "mm", min: 220, max: 360, default: 280 } },
      materials: [{ id: "timber", preset: "timber", color: "#d97706", metalness: 0.05, roughness: 0.72, opacity: 1.0, edge_outline: true }],
      parts: [{ id: "tread", name: "Stair Tread", op: "box", material: "timber", clippable: true, instanced: true, clip_mask: CLIP_MASK_STRUCTURE, tags: ["layer:circulation"], pos: [0, "$in.rise_mm * 0.5", 0], repeat: { mode: "linear", count: "$in.steps", step_pos: ["$in.tread_mm", "$in.rise_mm", 0] }, geom: { width: "$in.tread_mm", height: "$in.rise_mm", depth: "$in.width_mm" } }],
      sockets: { bottom: { role: "STAIR_END", pos: [0, 0, 0], dir: [-1, 0, 0], bore_mm: 200 }, top: { role: "STAIR_END", pos: ["$in.steps * $in.tread_mm", "$in.steps * $in.rise_mm", 0], dir: [1, 0, 0], bore_mm: 200 } },
    },
  ],
  simMacros: [
    {
      schema_version: "macro-sim-v1", macro_id: "sim.arch_hvac_airflow@1", title: "Architectural HVAC Supply Airflow & Phase Control",
      required_sockets: ["supply", "return_vent"],
      inputs_schema: { nominal_cfm: { type: "number", label: "Nominal Supply Flow", unit: "x", min: 0.2, max: 2.0, default: 1.0 } },
      controls: [{ id: "airflow_rate", label: "HVAC Airflow Rate", unit: "x", value: "$in.nominal_cfm", min: 0, max: 2, step: 0.05, control: "slider" }],
      states: [{ id: "air_changes_hr", label: "Air Changes / Hr", unit: "ACH", value: 6.0, min: 0, max: 16 }],
      rules: [{ id: "r_ach", kind: "expr", output_param: "air_changes_hr", expression: "6.0 * airflow_rate" }],
      socket_bindings: [
        { kind: "emitter_at_socket", socket: "supply", config: { rate_per_s: 36, speed_min: 1.2, speed_max: 2.4, spread_deg: 22, life_s: 2.4, size: 0.07, color: "#38bdf8", gravity: [0, -0.15, 0], drag: 0.25, rate_param: "airflow_rate", speed_param: "airflow_rate" } },
        { kind: "instrument_at_socket", socket: "supply", config: { kind: "badge", text: "HVAC SUPPLY", param_id: "air_changes_hr", unit: "ACH", color: "#38bdf8" } },
      ],
    },
  ],
  presets: [
    { id: "arch_smart_tower", label: "Smart Thermal Tower (BIM + HVAC + Sun)", icon: "🏛️", subtitle: "2-Storey zone temperatures, daylight sun & section box", kind: "ir", audiences: ["architect", "studio"], data: archThermalHvac as Record<string, unknown> },
    { id: "arch_sim", label: "Arch Sim (Network + PID): 2-Storey Thermal / HVAC / Door Smoke", icon: "🌡️", kind: "ir", audiences: ["studio", "architect"], data: archThermalHvac as Record<string, unknown> },
    { id: "arch_macro", label: "Arch Pack: 2-Story Cutaway Building (Instanced Columns + Duct)", icon: "🏗️", kind: "macro", audiences: ["studio", "architect"], data: ARCH_CUTAWAY_BUILDING_MACRO },
    { id: "arch_ir", label: "Arch IR: Pavilion (Reveal Sweep + Animated 6-Plane Box)", icon: "☀️", kind: "ir", audiences: ["studio", "architect"], data: archCutawayIr as Record<string, unknown> },
    { id: "ecohouse", label: "Eco-House Sun & Air", icon: "🏡", subtitle: "Sunlight, cooling AC & opening door!", kind: "ir", audiences: ["kids"], data: archThermalHvac as Record<string, unknown> },
  ],
  exporters: [
    {
      id: "arch_zone_schedule_csv",
      label: "BIM Thermal Zone & HVAC Schedule",
      extension: "csv",
      exportScene: (scene, frame) => {
        const params = frame?.params ?? Object.fromEntries(scene.params.map((p) => [p.id, p.value]));
        const lines = [
          `# Architectural Thermal Zone Schedule,${escapeCsvCell(scene.scene_id)},t=${(frame?.sim_time_s ?? 0).toFixed(2)}s`,
          "kind,id,label,level_or_flow,potential_or_metric,unit",
          ...(scene.sim_network?.compartments ?? []).map((c) => {
            const lvl = frame?.network_levels?.[c.id] ?? (c.initial_inventory / Math.max(c.capacity, 1e-6));
            const pot = frame?.network_potentials?.[c.id] ?? 0;
            return ["zone", c.id, c.label ?? c.id, `${(lvl * 100).toFixed(1)}%`, pot.toFixed(2), "fraction"].map(escapeCsvCell).join(",");
          }),
          ...scene.params.map((p) => ["param", p.id, p.label, (params[p.id] ?? p.value).toFixed(3), p.control, p.unit].map(escapeCsvCell).join(",")),
        ];
        return { filename: `${scene.scene_id}_zone_schedule.csv`, mimeType: "text/csv", content: lines.join("\n") + "\n" };
      },
    },
  ],
};
