import { CLIP_MASK_STRUCTURE } from "../contracts/ir";
import { escapeCsvCell } from "./declarativeExporters";
import type { DomainPackV2 } from "./types";

const MICROGRID_SCENE: Record<string, unknown> = {
  schema_version: "motion-scene-ir-v1",
  scene_id: "microgrid_bess_island",
  title: "Solar Microgrid & Cutaway Li-Ion BESS Container",
  description: "Daylight solar irradiance charges a cutaway BESS battery bank supplying critical AC load with autonomous grid islanding.",
  provenance: "DEMO_ILLUSTRATIVE_ONLY",
  domain_packs: ["electrical-microgrid"],
  units: { length: "m", time: "s" },
  scope_notice: "Illustrative microgrid DC/AC dispatch + BESS State-of-Charge simulation.",
  solver: { fixed_dt_s: 0.016, max_substeps: 4, particle_capacity: 0, rng_seed: 909, duration_s: 16.0, loop: true },
  params: [
    { id: "load_demand_kw", label: "Critical Facility Load", unit: "kW", value: 45, min: 10, max: 120, step: 5, provenance: "demo_illustrative", control: "slider" },
    { id: "grid_islanding", label: "Grid Blackout (Island Mode)", unit: "bool", value: 0, min: 0, max: 1, step: 1, provenance: "demo_illustrative", control: "toggle" },
    { id: "pv_output_kw", label: "Solar PV Generation", unit: "kW", value: 65, min: 0, max: 120, provenance: "demo_illustrative", control: "readonly" },
    { id: "bess_soc_pct", label: "BESS State of Charge", unit: "%", value: 68, min: 0, max: 100, provenance: "demo_illustrative", control: "readonly" },
    { id: "bess_temp_c", label: "BESS Pack Temp", unit: "°C", value: 32, min: 15, max: 65, provenance: "demo_illustrative", control: "readonly" },
  ],
  rules: [
    { id: "r_pv_sun", kind: "expr", output_param: "pv_output_kw", expression: "clamp(115 * sun_factor, 0, 120)" },
    { id: "r_soc_bal", kind: "integrator_balance", inlet_param: "pv_output_kw", outlet_param: "load_demand_kw", output_param: "bess_soc_pct", gain: 0.08 },
    { id: "r_bess_temp", kind: "expr", output_param: "bess_temp_c", expression: "clamp(24 + 0.16 * abs(pv_output_kw - load_demand_kw) + (grid_islanding > 0.5 ? 6 : 0), 18, 62)" },
  ],
  scenarios: [
    { id: "mg_noon_charge", label: "Noon Peak Charge", icon: "☀️", param_overrides: { load_demand_kw: 35, grid_islanding: 0 }, sun_elevation_deg: 74 },
    { id: "mg_blackout", label: "Grid Island Event!", icon: "🔋", param_overrides: { load_demand_kw: 85, grid_islanding: 1 }, sun_elevation_deg: 24 },
  ],
  lighting: { preset: "daylight", sun_azimuth_deg: 135, sun_elevation_deg: 56, crease_edges: true, shadows: true },
  camera: { position: [0.2, 2.2, 10.2], target: [0, 0.4, 0], fov_deg: 38, projection: "perspective" },
  cutaway: { enabled: true, mode: "plane", axis: "z", offset: 0.2, invert: false, cap_fill: true, cap_color: "#f59e0b", cap_hatch: true },
  materials: [
    { id: "pv_panel", preset: "anodized", color: "#1e40af", metalness: 0.65, roughness: 0.25, opacity: 1.0, edge_outline: true },
    { id: "bess_shell", preset: "steel", color: "#334155", metalness: 0.5, roughness: 0.35, opacity: 0.45 },
    { id: "bess_cells", preset: "anodized", color: "#10b981", metalness: 0.5, roughness: 0.35, opacity: 1.0, edge_outline: true },
    { id: "bus_dc", preset: "anodized", color: "#92400e", metalness: 0.6, roughness: 0.3, opacity: 1.0, flow_stripe: true, flow_speed: 2.0, flow_color: "#facc15" },
  ],
  nodes: [
    { id: "solar_pv", parent_id: null, name: "Solar PV Canopy", kind: "box", material_id: "pv_panel", position: [-2.8, 1.5, 0], rotation_deg: [0, 0, -16], scale: [1, 1, 1], visible: true, geom: { width: 2.6, height: 0.14, depth: 1.8 } },
    { id: "bess_container", parent_id: null, name: "BESS Cutaway Housing", kind: "box", material_id: "bess_shell", position: [1.6, 0.2, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clippable: true, geom: { width: 3.0, height: 1.8, depth: 1.6 } },
    { id: "bess_rack", parent_id: null, name: "Li-Ion Cell Bank", kind: "box", material_id: "bess_cells", position: [1.6, 0.2, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { width: 2.5, height: 1.3, depth: 1.1 }, bindings: { field_param: "bess_temp_c", field_colormap: "thermal", field_min: 20, field_max: 60, field_strength: 0.72 } },
    { id: "dc_bus", parent_id: null, name: "HVDC Bus Tie", kind: "tube", material_id: "bus_dc", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { radius: 0.1, corner_mode: "fillet_elbow", bend_radius: 0.3, tubular_segments: 32, closed: false, points: [[-2.4, 1.3, 0], [-0.4, 1.3, 0], [-0.4, 0.2, 0], [0.2, 0.2, 0]] }, bindings: { flow_param: "pv_output_kw" } },
  ],
  emitters: [],
  colliders: [],
  annotations: [
    { id: "pv_kw_g", kind: "gauge", text: "PV GEN", unit: "kW", param_id: "pv_output_kw", min: 0, max: 120, anchor: [-2.8, 2.2, 0], offset_px: [0, -28] },
    { id: "soc_g", kind: "gauge", text: "BESS SOC", unit: "%", param_id: "bess_soc_pct", min: 0, max: 100, warn_at: 20, anchor: [1.6, 1.3, 0], offset_px: [70, -28] },
  ],
  audio_cues: [],
  timeline: { tracks: [] },
};

export const ELECTRICAL_MICROGRID_PACK: DomainPackV2 = {
  id: "electrical-microgrid",
  version: "1.9.0",
  label: "Electrical Microgrid & Renewables",
  icon: "🔋",
  description: "Solar PV canopies, cutaway Li-Ion BESS battery racks, HVDC bus routing, and islanding dispatch.",
  audiences: ["studio", "architect", "kids"],
  routeKinds: ["wire"],
  geomMacros: [
    {
      schema_version: "macro-geom-v1",
      macro_id: "grid.solar_array@1",
      title: "Solar PV Canopy Array",
      uxml_type: "MICROGRID_PV",
      inputs_schema: { width_mm: { type: "number", label: "Array Width", unit: "mm", min: 1200, max: 6000, default: 2800 } },
      materials: [{ id: "pv", preset: "anodized", color: "#1d4ed8", metalness: 0.65, roughness: 0.24, opacity: 1.0, edge_outline: true }],
      parts: [{ id: "panel", name: "PV Panel", op: "box", material: "pv", clip_mask: CLIP_MASK_STRUCTURE, rot_deg: [0, 0, -16], geom: { width: "$in.width_mm", height: 140, depth: 1800 } }],
      sockets: { dc_out: { role: "POWER_OUT", pos: ["$in.width_mm * 0.45", -120, 0], dir: [1, 0, 0], bore_mm: 120, node_part: "panel" } },
    },
    {
      schema_version: "macro-geom-v1",
      macro_id: "grid.bess_battery@1",
      title: "Cutaway Li-Ion BESS Battery Rack",
      uxml_type: "MICROGRID_BESS",
      inputs_schema: { length_mm: { type: "number", label: "Container Length", unit: "mm", min: 2000, max: 8000, default: 3200 } },
      materials: [
        { id: "encl", preset: "steel", color: "#475569", metalness: 0.55, roughness: 0.35, opacity: 0.42 },
        { id: "cells", preset: "anodized", color: "#10b981", metalness: 0.5, roughness: 0.32, opacity: 1.0, edge_outline: true },
      ],
      parts: [
        { id: "housing", name: "BESS Enclosure", op: "box", material: "encl", clippable: true, geom: { width: "$in.length_mm", height: 1800, depth: 1600 } },
        { id: "cell_bank", name: "Li-Ion Cells", op: "box", material: "cells", geom: { width: "$in.length_mm * 0.82", height: 1300, depth: 1100 } },
      ],
      sockets: { dc_in: { role: "POWER_IN", pos: ["-$in.length_mm * 0.5", 200, 0], dir: [-1, 0, 0], bore_mm: 120, node_part: "cell_bank" }, ac_out: { role: "POWER_OUT", pos: ["$in.length_mm * 0.5", 200, 0], dir: [1, 0, 0], bore_mm: 120, node_part: "cell_bank" } },
    },
  ],
  simMacros: [],
  presets: [
    { id: "microgrid_bess", label: "Microgrid: Solar PV + Li-Ion BESS Island", icon: "🔋", subtitle: "Daylight solar charging & blackout islanding", kind: "ir", audiences: ["studio", "architect", "kids"], data: MICROGRID_SCENE },
  ],
  exporters: [
    {
      id: "microgrid_dispatch_csv",
      label: "Microgrid Dispatch & SOC CSV",
      extension: "csv",
      exportScene: (scene, frame) => {
        const params = frame?.params ?? Object.fromEntries(scene.params.map((p) => [p.id, p.value]));
        const lines = [
          `# Microgrid Dispatch Snapshot,${escapeCsvCell(scene.scene_id)},t=${(frame?.sim_time_s ?? 0).toFixed(2)}s`,
          "param,label,value,unit",
          ...scene.params.map((p) => [p.id, p.label, (params[p.id] ?? p.value).toFixed(3), p.unit].map(escapeCsvCell).join(",")),
        ];
        return { filename: `${scene.scene_id}_microgrid.csv`, mimeType: "text/csv", content: lines.join("\n") + "\n" };
      },
    },
  ],
};
