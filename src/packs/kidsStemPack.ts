import { CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE } from "../contracts/ir";
import { escapeHtml } from "./declarativeExporters";
import type { DomainPackV2 } from "./types";

import kidsHydroDam from "../../examples/demo_kids_hydro_dam.scene.json";
import kidsVolcano from "../../examples/demo_kids_volcano_cutaway.scene.json";

const KIDS_HYDRO_VILLAGE_MACRO: Record<string, unknown> = {
  schema_version: "macro-assembly-v1",
  provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
  title: "Kids STEM: Hydroelectric Dam Powering an Eco-House",
  units: { length: "mm" },
  instances: [
    { id: "DAM-1", name: "Hydro Dam", macro_id: "kids.hydro_dam@1", inputs: { dam_w_mm: 3400, dam_h_mm: 3000, turbine_r_mm: 650 }, pos_mm: [-2200, -1200, 0] },
    { id: "HOUSE-1", name: "Solar Eco-House", macro_id: "kids.solar_house@1", inputs: { width_mm: 2400, height_mm: 2100 }, pos_mm: [3600, -1200, 0] },
  ],
  socket_routes: [
    { line_no: "PWR-01", route_kind: "wire", from_socket: "DAM-1.power_out", to_socket: "HOUSE-1.power_in", od_mm: 160, flow_param: "rain_rate", flow_color: "#facc15", flow_speed: 2.2 },
  ],
  sim_instances: [{ id: "sim_hydro", macro_id: "sim.kids_hydro_power@1", socket_map: { water_out: "DAM-1.water_out", power_out: "DAM-1.power_out" }, part_map: { turbine: "DAM-1.turbine_group", bulb: "HOUSE-1.lamp_bulb" } }],
  animation_hints: { cutaway_axis: "z", storyboard_preset: "explainer_3shot", duration_s: 10.0 },
};

const KIDS_DC_CIRCUIT_SCENE: Record<string, unknown> = {
  schema_version: "motion-scene-ir-v1",
  scene_id: "kids_dc_circuit",
  title: "DC Battery Circuit & Smart Motor Lab",
  description: "Slide the battery voltage or flip the switch to power the spinning fan and light bulb!",
  provenance: "DEMO_ILLUSTRATIVE_ONLY",
  domain_packs: ["kids-stem"],
  units: { length: "m", time: "s" },
  scope_notice: "Interactive Kids STEM DC Voltage-Current-Power circuit demo.",
  solver: { fixed_dt_s: 0.016, max_substeps: 4, particle_capacity: 0, rng_seed: 404, duration_s: 12.0, loop: true },
  params: [
    { id: "battery_v", label: "Battery Voltage", unit: "V", value: 9.0, min: 0.0, max: 12.0, step: 0.5, provenance: "demo_illustrative", control: "slider" },
    { id: "switch_closed", label: "Circuit Switch", unit: "on/off", value: 1.0, min: 0.0, max: 1.0, step: 1.0, provenance: "demo_illustrative", control: "toggle" },
    { id: "circuit_res_ohm", label: "Load Resistance", unit: "Ohm", value: 6.0, min: 2.0, max: 16.0, step: 0.5, provenance: "demo_illustrative", control: "slider" },
    { id: "current_amps", label: "Circuit Current", unit: "A", value: 1.5, min: 0.0, max: 6.0, provenance: "demo_illustrative", control: "readonly" },
    { id: "power_watts", label: "Lamp Power", unit: "W", value: 13.5, min: 0.0, max: 72.0, provenance: "demo_illustrative", control: "readonly" },
    { id: "glow_level", label: "Bulb Glow", unit: "frac", value: 0.45, min: 0.0, max: 1.0, provenance: "demo_illustrative", control: "readonly" },
  ],
  rules: [
    { id: "r_amps", kind: "expr", output_param: "current_amps", expression: "switch_closed > 0.5 ? (battery_v / max(circuit_res_ohm, 0.5)) : 0" },
    { id: "r_watts", kind: "expr", output_param: "power_watts", expression: "battery_v * current_amps * switch_closed" },
    { id: "r_glow", kind: "expr", output_param: "glow_level", expression: "clamp(power_watts / 36, 0, 1)" },
  ],
  scenarios: [
    { id: "kids_turbo", label: "Super 12V Boost!", icon: "⚡", param_overrides: { battery_v: 12.0, switch_closed: 1.0, circuit_res_ohm: 3.0 } },
    { id: "kids_off", label: "Open Switch", icon: "🔌", param_overrides: { switch_closed: 0.0 } },
  ],
  lighting: { preset: "studio", crease_edges: true, shadows: true },
  camera: { position: [0, 1.5, 8.6], target: [0, 0.2, 0], fov_deg: 38, projection: "perspective" },
  cutaway: { enabled: false, mode: "plane", axis: "z", offset: 0.1, invert: false },
  materials: [
    { id: "battery_case", preset: "anodized", color: "#1d4ed8", metalness: 0.5, roughness: 0.35, opacity: 1.0, edge_outline: true },
    { id: "wire_live", preset: "anodized", color: "#b45309", metalness: 0.6, roughness: 0.3, opacity: 1.0, flow_stripe: true, flow_speed: 2.2, flow_color: "#facc15" },
    { id: "bulb_glow", preset: "emissive", color: "#facc15", emissive: "#fde047", metalness: 0.1, roughness: 0.2, opacity: 1.0 },
    { id: "fan_blade", preset: "anodized", color: "#10b981", metalness: 0.45, roughness: 0.3, opacity: 1.0, edge_outline: true },
  ],
  nodes: [
    { id: "battery", parent_id: null, name: "DC Battery Pack", kind: "box", material_id: "battery_case", position: [-2.4, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { width: 1.3, height: 1.7, depth: 0.9 } },
    { id: "wire_loop", parent_id: null, name: "Copper Loop", kind: "tube", material_id: "wire_live", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { radius: 0.1, corner_mode: "fillet_elbow", bend_radius: 0.35, tubular_segments: 48, closed: true, points: [[-1.7, 0.4, 0], [0, 0.4, 0], [2.4, 0.4, 0], [2.4, -0.7, 0], [-1.7, -0.7, 0]] }, bindings: { flow_param: "current_amps" } },
    { id: "bulb", parent_id: null, name: "Smart Light Bulb", kind: "cylinder", material_id: "bulb_glow", position: [0.3, 0.6, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { radius: 0.48, height: 0.85 }, bindings: { emissive_param: "glow_level", field_param: "glow_level", field_colormap: "thermal", field_min: 0, field_max: 1, field_strength: 0.4 } },
    { id: "motor_rotor", parent_id: null, name: "DC Fan Rotor", kind: "box", material_id: "fan_blade", position: [2.4, 0.4, 0.35], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { width: 1.2, height: 0.25, depth: 0.12 }, bindings: { spin_param: "current_amps", spin_axis: "z", spin_deg_per_s: -220 } },
  ],
  emitters: [],
  colliders: [],
  annotations: [
    { id: "amp_gauge", kind: "gauge", text: "CURRENT", unit: "A", param_id: "current_amps", min: 0, max: 6, warn_at: 4.5, anchor: [-0.8, 0.6, 0], offset_px: [0, -35] },
    { id: "watt_badge", kind: "badge", text: "POWER", param_id: "power_watts", unit: "W", color: "#facc15", anchor: [0.3, 1.15, 0], offset_px: [45, -24] },
  ],
  audio_cues: [],
  timeline: { tracks: [] },
};

export const KIDS_STEM_PACK: DomainPackV2 = {
  id: "kids-stem",
  version: "1.9.0",
  label: "Kids STEM & Science Fair Lab",
  icon: "🧪",
  description: "Snap-together science fair kits: DC circuit & fan, hydroelectric dam & turbine, cutaway volcano, solar eco-house, electric wires, and flowing water channels.",
  audiences: ["kids", "studio"],
  routeKinds: ["wire", "water_channel"],
  geomMacros: [
    {
      schema_version: "macro-geom-v1",
      macro_id: "kids.hydro_dam@1",
      title: "Hydroelectric Dam & Spinning Turbine",
      uxml_type: "KIDS_HYDRO_DAM",
      inputs_schema: {
        dam_w_mm: { type: "number", label: "Dam Width", unit: "mm", min: 1500, max: 6000, step: 250, default: 3400 },
        dam_h_mm: { type: "number", label: "Dam Height", unit: "mm", min: 1500, max: 5000, step: 250, default: 3000 },
        turbine_r_mm: { type: "number", label: "Turbine Radius", unit: "mm", min: 300, max: 1200, step: 50, default: 650 },
      },
      materials: [
        { id: "concrete", preset: "concrete", color: "#cbd5e1", metalness: 0.06, roughness: 0.85, opacity: 1.0, edge_outline: true },
        { id: "water", preset: "fluid", color: "#0ea5e9", metalness: 0.05, roughness: 0.15, opacity: 0.82, wave_amp: 0.05, wave_speed: 1.5 },
        { id: "turbine", preset: "anodized", color: "#f59e0b", metalness: 0.65, roughness: 0.25, opacity: 1.0, edge_outline: true },
      ],
      parts: [
        { id: "dam_wall", name: "Concrete Dam Wall", op: "box", material: "concrete", clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, pos: [0, "$in.dam_h_mm * 0.5", 0], geom: { width: 900, height: "$in.dam_h_mm", depth: "$in.dam_w_mm" } },
        { id: "reservoir", name: "Reservoir Water", op: "fluid_volume", material: "water", clippable: false, pos: [-2100, 0, 0], geom: { width: 3200, max_height: "$in.dam_h_mm * 0.92", depth: "$in.dam_w_mm * 0.95" } },
        { id: "turbine_group", name: "Hydro Turbine Wheel", op: "group", pos: [1450, 750, 0] },
        { id: "turbine_hub", name: "Turbine Hub", op: "cylinder", parent: "turbine_group", material: "turbine", rot_deg: [90, 0, 0], geom: { radius: "$in.turbine_r_mm * 0.3", height: 550 } },
        { id: "turbine_blade", name: "Turbine Blade", op: "plate", parent: "turbine_group", material: "turbine", repeat: { mode: "polar_z", count: 6, radius: "$in.turbine_r_mm * 0.6", start_deg: 0, sweep_deg: 360 }, geom: { width: "$in.turbine_r_mm * 0.7", height: 140, depth: 480 } },
      ],
      sockets: {
        water_in: { role: "WATER_IN", pos: [-3700, "$in.dam_h_mm * 0.8", 0], dir: [-1, 0, 0], bore_mm: 500 },
        water_out: { role: "WATER_OUT", pos: [2150, 500, 0], dir: [1, 0, 0], bore_mm: 460 },
        power_out: { role: "POWER_OUT", pos: [1450, 1550, 0], dir: [0, 1, 0], bore_mm: 160 },
      },
    },
    {
      schema_version: "macro-geom-v1",
      macro_id: "kids.solar_house@1",
      title: "Solar Eco-House & Glowing Bulb",
      uxml_type: "KIDS_SOLAR_HOUSE",
      inputs_schema: {
        width_mm: { type: "number", label: "House Width", unit: "mm", min: 1500, max: 5000, step: 250, default: 2600 },
        height_mm: { type: "number", label: "House Height", unit: "mm", min: 1500, max: 4000, step: 250, default: 2200 },
      },
      materials: [
        { id: "walls", preset: "plaster", color: "#fde68a", metalness: 0.02, roughness: 0.88, opacity: 1.0, edge_outline: true },
        { id: "solar", preset: "anodized", color: "#1d4ed8", metalness: 0.6, roughness: 0.25, opacity: 1.0, edge_outline: true },
        { id: "bulb", preset: "emissive", color: "#facc15", emissive: "#facc15", metalness: 0.1, roughness: 0.2, opacity: 1.0 },
      ],
      parts: [
        { id: "house_body", name: "Eco-House Walls", op: "box", material: "walls", clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["layer:walls"], pos: [0, "$in.height_mm * 0.5", 0], geom: { width: "$in.width_mm", height: "$in.height_mm", depth: "$in.width_mm" } },
        { id: "solar_panel", name: "Rooftop Solar Panel", op: "box", material: "solar", clippable: false, clip_mask: CLIP_MASK_STRUCTURE, tags: ["layer:roof"], pos: [0, "$in.height_mm + 220", 0], rot_deg: [0, 0, -18], explode: [0, 900, 0], geom: { width: "$in.width_mm * 1.15", height: 140, depth: "$in.width_mm * 1.1" } },
        { id: "lamp_bulb", name: "Smart Light Bulb", op: "cylinder", material: "bulb", pos: [0, "$in.height_mm * 0.65", 0], geom: { radius: 280, height: 420 } },
      ],
      sockets: {
        power_in: { role: "POWER_IN", pos: ["-$in.width_mm * 0.55", "$in.height_mm * 0.7", 0], dir: [-1, 0, 0], bore_mm: 140 },
        power_out: { role: "POWER_OUT", pos: ["$in.width_mm * 0.55", "$in.height_mm * 0.7", 0], dir: [1, 0, 0], bore_mm: 140 },
      },
    },
    {
      schema_version: "macro-geom-v1",
      macro_id: "kids.volcano_cutaway@1",
      title: "Cutaway Volcano Cone & Magma Chamber",
      uxml_type: "KIDS_VOLCANO",
      inputs_schema: {
        base_r_mm: { type: "number", label: "Volcano Base Radius", unit: "mm", min: 1500, max: 6000, step: 250, default: 3200 },
        height_mm: { type: "number", label: "Volcano Height", unit: "mm", min: 1500, max: 5000, step: 250, default: 3400 },
      },
      materials: [
        { id: "rock", preset: "matte", color: "#57534e", metalness: 0.05, roughness: 0.92, opacity: 1.0, edge_outline: true },
        { id: "magma", preset: "emissive", color: "#ef4444", emissive: "#f97316", metalness: 0.1, roughness: 0.35, opacity: 1.0 },
      ],
      parts: [
        { id: "cone_outer", name: "Volcano Rock Crust", op: "revolve_profile", material: "rock", clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["layer:crust"], pos: [0, 0, 0], geom: { segments: 32, profile: [["$in.base_r_mm", 0], ["$in.base_r_mm * 0.65", "$in.height_mm * 0.45"], ["$in.base_r_mm * 0.24", "$in.height_mm"], ["$in.base_r_mm * 0.15", "$in.height_mm"]] } },
        { id: "magma_conduit", name: "Magma Conduit", op: "cylinder", material: "magma", clippable: false, tags: ["layer:magma"], pos: [0, "$in.height_mm * 0.48", 0], geom: { radius_bottom: "$in.base_r_mm * 0.3", radius_top: "$in.base_r_mm * 0.12", height: "$in.height_mm * 0.96" } },
      ],
      sockets: {
        crater_vent: { role: "VENT", pos: [0, "$in.height_mm", 0], dir: [0, 1, 0], bore_mm: 550 },
      },
    },
  ],
  simMacros: [
    {
      schema_version: "macro-sim-v1",
      macro_id: "sim.kids_hydro_power@1",
      title: "Hydro Water Flow -> Turbine Spin -> House Light",
      required_sockets: ["water_out", "power_out"],
      controls: [{ id: "rain_rate", label: "Rainfall Strength", unit: "x", value: 1.0, min: 0, max: 2.0, step: 0.05, control: "slider" }],
      states: [{ id: "power_kw", label: "Clean Electricity", unit: "kW", value: 120, min: 0, max: 300 }],
      rules: [{ id: "r_kw", kind: "expr", output_param: "power_kw", expression: "140 * rain_rate" }],
      socket_bindings: [
        { kind: "emitter_at_socket", socket: "water_out", config: { rate_per_s: 55, speed_min: 1.6, speed_max: 2.8, spread_deg: 18, life_s: 1.8, size: 0.09, color: "#38bdf8", gravity: [0, -2.5, 0], drag: 0.1, rate_param: "rain_rate", speed_param: "rain_rate" } },
        { kind: "drive_node", part: "turbine", config: { spin_param: "rain_rate", spin_axis: "z", spin_deg_per_s: -220 } },
        { kind: "drive_node", part: "bulb", config: { emissive_param: "rain_rate" } },
        { kind: "instrument_at_socket", socket: "power_out", config: { kind: "badge", text: "HYDRO POWER", param_id: "power_kw", unit: "kW", color: "#facc15" } },
      ],
    },
  ],
  presets: [
    { id: "kids_dc_circuit", label: "DC Circuit & Motor", icon: "⚡", subtitle: "Battery voltage, switch & glowing bulb!", kind: "ir", audiences: ["kids", "studio"], data: KIDS_DC_CIRCUIT_SCENE },
    { id: "kids_dam", label: "Hydroelectric Dam", icon: "💧", subtitle: "Rain → Reservoir → Turbine → Power!", kind: "ir", audiences: ["kids", "studio"], data: kidsHydroDam as Record<string, unknown> },
    { id: "kids_volcano", label: "Cutaway Volcano Lab", icon: "🌋", subtitle: "Magma pressure + slice-open eruption!", kind: "ir", audiences: ["kids", "studio"], data: kidsVolcano as Record<string, unknown> },
    { id: "village", label: "Snap-Kit Hydro Village", icon: "🏘️", subtitle: "Editable Dam + Wire + Solar House!", kind: "macro", audiences: ["kids"], data: KIDS_HYDRO_VILLAGE_MACRO },
  ],
  exporters: [
    {
      id: "kids_science_card_html",
      label: "Science Fair Project Poster",
      extension: "html",
      exportScene: (scene, frame) => {
        const params = frame?.params ?? Object.fromEntries(scene.params.map((p) => [p.id, p.value]));
        const safeTitle = escapeHtml(scene.title);
        const rows = scene.params.map((p) => `<tr><td>${escapeHtml(p.label)}</td><td><code>${escapeHtml((params[p.id] ?? p.value).toFixed(2))}</code></td><td>${escapeHtml(p.unit)}</td></tr>`).join("");
        const html = `<!doctype html><html><head><meta charset="utf-8"/><title>${safeTitle}</title><style>body{font-family:system-ui,sans-serif;padding:24px;background:#0f172a;color:#e2e8f0}.card{max-width:720px;margin:0 auto;background:#1e293b;border-radius:16px;padding:24px;border:2px solid #38bdf8}h1{color:#38bdf8;margin-top:0}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #334155;text-align:left}</style></head><body><div class="card"><h1>🧪 ${safeTitle}</h1><p>${escapeHtml(scene.description ?? scene.scope_notice)}</p><h2>Experiment Readings (t = ${(frame?.sim_time_s ?? 0).toFixed(1)}s)</h2><table><tr><th>Control / Sensor</th><th>Value</th><th>Unit</th></tr>${rows}</table></div></body></html>`;
        return { filename: `${scene.scene_id}_poster.html`, mimeType: "text/html", content: html };
      },
    },
  ],
};
