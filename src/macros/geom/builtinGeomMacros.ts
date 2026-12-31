import type { MacroGeomDef } from "./types";

export const BUILTIN_GEOM_MACROS: MacroGeomDef[] = [
  {
    schema_version: "macro-geom-v1", macro_id: "cyclone.separator@1", title: "Cyclone Gas-Solids Separator", uxml_type: "VESSEL_VERTICAL",
    inputs_schema: {
      body_od_mm: { type: "number", label: "Body OD", unit: "mm", min: 400, max: 5000, step: 50, default: 1600 },
      cyl_h_mm: { type: "number", label: "Cylinder Height", unit: "mm", min: 400, max: 6000, step: 50, default: 1900 },
      cone_h_mm: { type: "number", label: "Cone Height", unit: "mm", min: 500, max: 7000, step: 50, default: 2300 },
      vortex_od_mm: { type: "number", label: "Vortex Finder OD", unit: "mm", min: 150, max: 2000, step: 25, default: 620 },
      inlet_w_mm: { type: "number", label: "Inlet Duct Width", unit: "mm", min: 120, max: 1500, step: 20, default: 420 },
      cutaway: { type: "boolean", label: "Cutaway Shell", unit: "bool", default: true },
    },
    materials: [
      { id: "shell", preset: "steel", color: "#94a3b8", metalness: 0.58, roughness: 0.36, opacity: 0.48 },
      { id: "internal", preset: "steel", color: "#334155", metalness: 0.72, roughness: 0.32, opacity: 1.0 },
      { id: "inlet_duct", preset: "steel", color: "#1e3a5f", metalness: 0.52, roughness: 0.34, opacity: 0.94 },
    ],
    parts: [
      { id: "body_shell", name: "Cyclone Revolved Shell", op: "revolve_profile", material: "shell", clippable: true, pos: [0, 0, 0], explode: [0, 0, -1400], geom: { segments: 40, profile: [["$in.body_od_mm * 0.14", "-$in.cone_h_mm"], ["$in.body_od_mm * 0.5", "0"], ["$in.body_od_mm * 0.5", "$in.cyl_h_mm"], ["$in.vortex_od_mm * 0.5", "$in.cyl_h_mm"]] } },
      { id: "vortex_finder", name: "Vortex Finder Pipe", op: "cylinder", material: "internal", pos: [0, "$in.cyl_h_mm * 0.72", 0], explode: [0, 1500, 0], geom: { radius: "$in.vortex_od_mm * 0.5", height: "$in.cyl_h_mm * 1.15" } },
      { id: "inlet_chute", name: "Tangential Inlet Chute", op: "box", material: "inlet_duct", pos: ["-$in.body_od_mm * 0.62", "$in.cyl_h_mm * 0.78", "$in.body_od_mm * 0.28"], explode: [-1200, 0, 400], geom: { width: "$in.body_od_mm * 0.75", height: "$in.inlet_w_mm * 1.35", depth: "$in.inlet_w_mm" } },
      { id: "dust_bin", name: "Dust Collection Boot", op: "cylinder", material: "internal", pos: [0, "-$in.cone_h_mm - 320", 0], explode: [0, -1400, 0], geom: { radius_top: "$in.body_od_mm * 0.16", radius_bottom: "$in.body_od_mm * 0.22", height: 640 } },
    ],
    sockets: {
      inlet: { role: "INLET", pos: ["-$in.body_od_mm * 0.95", "$in.cyl_h_mm * 0.78", "$in.body_od_mm * 0.28"], dir: [-1, 0, 0], bore_mm: "$in.inlet_w_mm", node_part: "inlet_chute" },
      gas_outlet: { role: "OUTLET", pos: [0, "$in.cyl_h_mm * 1.28", 0], dir: [0, 1, 0], bore_mm: "$in.vortex_od_mm", node_part: "vortex_finder" },
      dust_underflow: { role: "DRAIN", pos: [0, "-$in.cone_h_mm - 640", 0], dir: [0, -1, 0], bore_mm: "$in.body_od_mm * 0.28", node_part: "dust_bin" },
      vortex_core: { role: "INTERNAL", pos: [0, "$in.cyl_h_mm * 0.45", 0], dir: [0, -1, 0], bore_mm: "$in.body_od_mm", node_part: "body_shell" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "vessel.horizontal@1", title: "Horizontal Process Drum", uxml_type: "VESSEL_HORIZONTAL",
    inputs_schema: {
      od_mm: { type: "number", label: "Shell OD", unit: "mm", min: 800, max: 6000, step: 100, default: 2600 },
      tan_len_mm: { type: "number", label: "Tan-to-Tan Length", unit: "mm", min: 1500, max: 14000, step: 100, default: 5000 },
      nozzle_od_mm: { type: "number", label: "Nozzle OD", unit: "mm", min: 100, max: 900, step: 25, default: 320 },
      has_mist_pad: { type: "boolean", label: "Mist Pad", unit: "bool", default: true },
      baffle_count: { type: "integer", label: "Internal Baffles", unit: "count", min: 1, max: 5, step: 1, default: 2 },
    },
    materials: [
      { id: "shell", preset: "steel", color: "#cbd5e1", metalness: 0.56, roughness: 0.36, opacity: 0.44 },
      { id: "dark_steel", preset: "steel", color: "#334155", metalness: 0.72, roughness: 0.32, opacity: 1.0 },
      { id: "mesh", preset: "mesh", color: "#94a3b8", metalness: 0.45, roughness: 0.62, opacity: 0.86 },
      { id: "fluid", preset: "fluid", color: "#0284c7", metalness: 0.08, roughness: 0.18, opacity: 0.82, wave_amp: 0.05, wave_speed: 1.3 },
    ],
    parts: [
      { id: "shell", name: "Horizontal Shell", op: "capsule", material: "shell", clippable: true, pos: [0, 0, 0], rot_deg: [0, 0, 90], explode: [0, 0, -1600], geom: { radius: "$in.od_mm * 0.5", length: "$in.tan_len_mm" } },
      { id: "inlet_nozzle", name: "Inlet Nozzle", op: "cylinder", material: "dark_steel", pos: ["-$in.tan_len_mm * 0.5 - $in.od_mm * 0.45", "$in.od_mm * 0.12", 0], rot_deg: [0, 0, 90], explode: [-1400, 0, 0], geom: { radius: "$in.nozzle_od_mm * 0.5", height: "$in.od_mm * 0.55" } },
      { id: "outlet_nozzle", name: "Vapor Outlet Nozzle", op: "cylinder", material: "dark_steel", pos: ["$in.tan_len_mm * 0.5 + $in.od_mm * 0.45", "$in.od_mm * 0.22", 0], rot_deg: [0, 0, 90], explode: [1400, 0, 0], geom: { radius: "$in.nozzle_od_mm * 0.45", height: "$in.od_mm * 0.55" } },
      { id: "relief_nozzle", name: "Top Relief Nozzle", op: "cylinder", material: "dark_steel", pos: ["$in.tan_len_mm * 0.18", "$in.od_mm * 0.62", 0], explode: [0, 1200, 0], geom: { radius: "$in.nozzle_od_mm * 0.36", height: "$in.od_mm * 0.38" } },
      { id: "baffle", name: "Internal Baffle", op: "plate", material: "dark_steel", pos: ["-$in.tan_len_mm * 0.35", "-$in.od_mm * 0.08", 0], explode: [0, 700, 800], repeat: { mode: "linear", count: "$in.baffle_count", step_pos: ["$in.tan_len_mm * 0.65 / max($in.baffle_count, 1)", 0, 0] }, geom: { width: 120, height: "$in.od_mm * 0.62", depth: "$in.od_mm * 0.72" } },
      { id: "mist_pad", name: "Mist Extractor Pad", op: "mesh_grid", material: "mesh", when: "$in.has_mist_pad", pos: ["$in.tan_len_mm * 0.42", "$in.od_mm * 0.24", 0], explode: [800, 800, 600], geom: { width: 420, height: "$in.od_mm * 0.42", depth: "$in.od_mm * 0.68" } },
      { id: "fluid_body", name: "Liquid Holdup Zone", op: "fluid_volume", material: "fluid", pos: ["-$in.tan_len_mm * 0.1", "-$in.od_mm * 0.46", 0], geom: { width: "$in.tan_len_mm * 0.84", max_height: "$in.od_mm * 0.85", depth: "$in.od_mm * 0.72" } },
    ],
    sockets: {
      inlet: { role: "INLET", pos: ["-$in.tan_len_mm * 0.5 - $in.od_mm * 0.72", "$in.od_mm * 0.12", 0], dir: [-1, 0, 0], bore_mm: "$in.nozzle_od_mm", node_part: "inlet_nozzle" },
      vapor_outlet: { role: "OUTLET", pos: ["$in.tan_len_mm * 0.5 + $in.od_mm * 0.72", "$in.od_mm * 0.22", 0], dir: [1, 0, 0], bore_mm: "$in.nozzle_od_mm * 0.9", node_part: "outlet_nozzle" },
      relief_top: { role: "RELIEF", pos: ["$in.tan_len_mm * 0.18", "$in.od_mm * 0.81", 0], dir: [0, 1, 0], bore_mm: "$in.nozzle_od_mm * 0.72", node_part: "relief_nozzle" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "valve.relief@1", title: "Spring-Loaded Relief Valve", uxml_type: "VALVE",
    inputs_schema: {
      body_od_mm: { type: "number", label: "Body OD", unit: "mm", min: 100, max: 600, step: 10, default: 260 },
      spring_h_mm: { type: "number", label: "Spring Height", unit: "mm", min: 200, max: 1200, step: 25, default: 580 },
      turns: { type: "integer", label: "Spring Turns", unit: "turns", min: 3, max: 10, step: 1, default: 5 },
    },
    materials: [
      { id: "body", preset: "steel", color: "#475569", metalness: 0.72, roughness: 0.32, opacity: 1.0 },
      { id: "trim", preset: "steel", color: "#f59e0b", metalness: 0.8, roughness: 0.24, opacity: 1.0 },
      { id: "beacon", preset: "emissive", color: "#dc2626", emissive: "#ef4444", metalness: 0.2, roughness: 0.3, opacity: 1.0 },
    ],
    parts: [
      { id: "valve_body", name: "Relief Valve Body", op: "revolve_profile", material: "body", clippable: true, pos: [0, 0, 0], explode: [0, 800, 0], geom: { segments: 28, profile: [["$in.body_od_mm * 0.7", "0"], ["$in.body_od_mm * 0.7", "110"], ["$in.body_od_mm * 0.45", "160"], ["$in.body_od_mm * 0.52", "480"], ["$in.body_od_mm * 0.68", "560"], ["$in.body_od_mm * 0.35", "560"]] } },
      { id: "spring_coil", name: "Relief Spring", op: "coil", material: "trim", pos: [0, "560 + $in.spring_h_mm * 0.5", 0], explode: [0, 1400, 0], geom: { radius: "$in.body_od_mm * 0.42", height: "$in.spring_h_mm", turns: "$in.turns" } },
      { id: "vent_stub", name: "Discharge Vent Stub", op: "cylinder", material: "body", pos: ["$in.body_od_mm * 0.9", 360, 0], rot_deg: [0, 0, 90], explode: [600, 800, 0], geom: { radius: "$in.body_od_mm * 0.32", height: "$in.body_od_mm * 1.1" } },
      { id: "status_lamp", name: "Relief Status Beacon", op: "box", material: "beacon", pos: ["$in.body_od_mm * 1.0", "560 + $in.spring_h_mm * 0.5", 0], geom: { width: 220, height: 220, depth: 220 } },
    ],
    sockets: {
      base: { role: "MOUNT", pos: [0, 0, 0], dir: [0, -1, 0], bore_mm: "$in.body_od_mm" },
      vent_tip: { role: "VENT", pos: ["$in.body_od_mm * 1.45", 360, 0], dir: [0.85, 0.55, 0], bore_mm: "$in.body_od_mm * 0.64", node_part: "vent_stub" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "flange.bolted@1", title: "Extruded Bolted Flange Ring", uxml_type: "FLANGE",
    inputs_schema: {
      pipe_od_mm: { type: "number", label: "Pipe OD", unit: "mm", min: 60, max: 1200, step: 10, default: 320 },
      flange_od_mm: { type: "number", label: "Flange OD", unit: "mm", min: 140, max: 1800, step: 10, default: 540 },
      thickness_mm: { type: "number", label: "Thickness", unit: "mm", min: 20, max: 180, step: 5, default: 65 },
      bolt_count: { type: "integer", label: "Bolt Count", unit: "bolts", min: 4, max: 16, step: 2, default: 8 },
    },
    materials: [
      { id: "flange_steel", preset: "steel", color: "#475569", metalness: 0.76, roughness: 0.3, opacity: 1.0 },
      { id: "bolt_gold", preset: "steel", color: "#f59e0b", metalness: 0.85, roughness: 0.22, opacity: 1.0 },
    ],
    parts: [
      { id: "ring", name: "Extruded Flange Ring", op: "extrude_profile", material: "flange_steel", pos: [0, 0, "-$in.thickness_mm * 0.5"], geom: { depth: "$in.thickness_mm", bevel: 6, circle_outer_r: "$in.flange_od_mm * 0.5", circle_inner_r: "$in.pipe_od_mm * 0.5", segments: 28 } },
      { id: "bolt", name: "Flange Bolt", op: "cylinder", material: "bolt_gold", rot_deg: [90, 0, 0], explode: [0, 0, 600], repeat: { mode: "polar_z", count: "$in.bolt_count", radius: "($in.flange_od_mm + $in.pipe_od_mm) * 0.25", start_deg: 0, sweep_deg: 360 }, geom: { radius: "$in.flange_od_mm * 0.04", height: "$in.thickness_mm * 1.9" } },
    ],
    sockets: {
      face_a: { role: "FLANGE_END_1", pos: [0, 0, "-$in.thickness_mm * 0.5"], dir: [0, 0, -1], bore_mm: "$in.pipe_od_mm" },
      face_b: { role: "FLANGE_END_2", pos: [0, 0, "$in.thickness_mm * 0.5"], dir: [0, 0, 1], bore_mm: "$in.pipe_od_mm" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "pump.centrifugal@1", title: "Centrifugal Pump (Spinning Rotor Group)", uxml_type: "PUMP_CENTRIFUGAL",
    inputs_schema: {
      volute_r_mm: { type: "number", label: "Volute Radius", unit: "mm", min: 400, max: 3000, step: 50, default: 1100 },
      vane_count: { type: "integer", label: "Impeller Vanes", unit: "vanes", min: 3, max: 8, step: 1, default: 5 },
      nozzle_od_mm: { type: "number", label: "Nozzle OD", unit: "mm", min: 100, max: 800, step: 25, default: 320 },
    },
    materials: [
      { id: "casing", preset: "steel", color: "#64748b", metalness: 0.65, roughness: 0.36, opacity: 0.85 },
      { id: "bronze", preset: "steel", color: "#d97706", metalness: 0.8, roughness: 0.25, opacity: 1.0 },
      { id: "shaft", preset: "steel", color: "#cbd5e1", metalness: 0.88, roughness: 0.2, opacity: 1.0 },
    ],
    parts: [
      { id: "volute", name: "Volute Casing", op: "torus", material: "casing", clippable: true, explode: [0, 0, -1200], geom: { radius: "$in.volute_r_mm", tube: "$in.volute_r_mm * 0.34" } },
      { id: "rotor_group", name: "Spinning Rotor Group", op: "group", pos: [0, 0, 0], explode: [0, 0, 1500] },
      { id: "rotor_hub", name: "Impeller Hub", op: "cylinder", parent: "rotor_group", material: "shaft", rot_deg: [90, 0, 0], geom: { radius: "$in.volute_r_mm * 0.28", height: "$in.volute_r_mm * 0.38" } },
      { id: "vane", name: "Impeller Vane", op: "plate", parent: "rotor_group", material: "bronze", repeat: { mode: "polar_z", count: "$in.vane_count", radius: "$in.volute_r_mm * 0.5", start_deg: 0, sweep_deg: 360 }, geom: { width: "$in.volute_r_mm * 0.48", height: "$in.volute_r_mm * 0.11", depth: "$in.volute_r_mm * 0.28" } },
      { id: "suction", name: "Suction Nozzle", op: "cylinder", material: "casing", pos: ["-$in.volute_r_mm * 1.65", 0, 0], rot_deg: [0, 0, 90], explode: [-1200, 0, 0], geom: { radius: "$in.nozzle_od_mm * 0.5", height: "$in.volute_r_mm * 0.95" } },
      { id: "discharge", name: "Discharge Nozzle", op: "cylinder", material: "casing", pos: ["$in.volute_r_mm * 0.85", "$in.volute_r_mm * 1.4", 0], explode: [0, 1200, 0], geom: { radius: "$in.nozzle_od_mm * 0.42", height: "$in.volute_r_mm * 1.0" } },
    ],
    sockets: {
      suction: { role: "INLET", pos: ["-$in.volute_r_mm * 2.1", 0, 0], dir: [-1, 0, 0], bore_mm: "$in.nozzle_od_mm", node_part: "suction" },
      discharge: { role: "OUTLET", pos: ["$in.volute_r_mm * 0.85", "$in.volute_r_mm * 1.9", 0], dir: [0, 1, 0], bore_mm: "$in.nozzle_od_mm * 0.84", node_part: "discharge" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "vessel.separator_3phase@1", title: "3-Phase Horizontal Separator (Baffle + Weir + Stratified Water/Oil + Mist Pad)", uxml_type: "VESSEL_SEPARATOR_3PHASE",
    inputs_schema: {
      od_mm: { type: "number", label: "Shell OD", unit: "mm", min: 1200, max: 5000, step: 100, default: 2600 },
      tan_len_mm: { type: "number", label: "Tan-to-Tan Length", unit: "mm", min: 3000, max: 14000, step: 100, default: 6600 },
      nozzle_od_mm: { type: "number", label: "Nozzle OD", unit: "mm", min: 120, max: 900, step: 25, default: 340 },
      water_frac: { type: "number", label: "Water Level Frac", unit: "frac", min: 0.08, max: 0.5, step: 0.02, default: 0.29 },
      oil_frac: { type: "number", label: "Oil Top Frac", unit: "frac", min: 0.18, max: 0.78, step: 0.02, default: 0.54 },
      weir_frac: { type: "number", label: "Weir Height Frac", unit: "frac", min: 0.22, max: 0.8, step: 0.02, default: 0.56 },
      has_mist_pad: { type: "boolean", label: "Demister Pad", unit: "bool", default: true },
    },
    materials: [
      { id: "shell", preset: "glass", color: "#94a3b8", metalness: 0.52, roughness: 0.22, opacity: 0.36 },
      { id: "dark_steel", preset: "steel", color: "#334155", metalness: 0.74, roughness: 0.32, opacity: 1.0 },
      { id: "water", preset: "fluid", color: "#0284c7", metalness: 0.05, roughness: 0.14, opacity: 0.86, wave_amp: 0.055, wave_speed: 1.4 },
      { id: "oil", preset: "fluid", color: "#d97706", metalness: 0.08, roughness: 0.16, opacity: 0.84, wave_amp: 0.06, wave_speed: 1.6 },
      { id: "oil_flow", preset: "fluid", color: "#b45309", metalness: 0.1, roughness: 0.2, opacity: 0.9, flow_stripe: true, flow_speed: 1.8, flow_color: "#fbbf24" },
      { id: "mesh", preset: "mesh", color: "#cbd5e1", metalness: 0.48, roughness: 0.58, opacity: 0.88 },
    ],
    parts: [
      { id: "shell", name: "Separator Outer Shell", op: "capsule", material: "shell", clippable: true, pos: [0, 0, 0], rot_deg: [0, 0, 90], explode: [0, 0, -1800], geom: { radius: "$in.od_mm * 0.5", length: "$in.tan_len_mm" } },
      { id: "saddle_left", name: "Left Support Saddle", op: "box", material: "dark_steel", pos: ["-$in.tan_len_mm * 0.34", "-$in.od_mm * 0.58", 0], geom: { width: 420, height: 420, depth: "$in.od_mm * 0.72" } },
      { id: "saddle_right", name: "Right Support Saddle", op: "box", material: "dark_steel", pos: ["$in.tan_len_mm * 0.34", "-$in.od_mm * 0.58", 0], geom: { width: 420, height: 420, depth: "$in.od_mm * 0.72" } },
      { id: "inlet_nozzle", name: "Feed Inlet Nozzle", op: "cylinder", material: "dark_steel", pos: ["-$in.tan_len_mm * 0.5 - $in.od_mm * 0.54", 0, 0], rot_deg: [0, 0, 90], explode: [-1200, 0, 0], geom: { radius: "$in.nozzle_od_mm * 0.55", height: "$in.od_mm * 0.7" } },
      { id: "inlet_baffle", name: "Inlet Momentum Baffle", op: "plate", material: "dark_steel", pos: ["-$in.tan_len_mm * 0.39", 0, 0], explode: [0, 800, 700], geom: { width: 130, height: "$in.od_mm * 0.56", depth: "$in.od_mm * 0.68" } },
      { id: "water_phase", name: "Water Phase (Heaviest)", op: "fluid_volume", material: "water", clippable: true, pos: ["-$in.tan_len_mm * 0.13", 0, 0], geom: { container_shape: "cylinder_x", width: "$in.tan_len_mm * 0.78", max_height: "$in.od_mm", depth: "$in.od_mm", vessel_radius: "$in.od_mm * 0.482", tan_half_len: "$in.tan_len_mm * 0.24", bottom_frac: 0.015, top_frac: "$in.water_frac", turbulence: 0.75, meniscus_color: "#bae6fd" } },
      { id: "oil_phase", name: "Oil Phase (Middle Layer)", op: "fluid_volume", material: "oil", clippable: true, pos: ["-$in.tan_len_mm * 0.13", 0, 0], geom: { container_shape: "cylinder_x", width: "$in.tan_len_mm * 0.78", max_height: "$in.od_mm", depth: "$in.od_mm", vessel_radius: "$in.od_mm * 0.482", tan_half_len: "$in.tan_len_mm * 0.24", bottom_frac: "$in.water_frac", top_frac: "$in.oil_frac", turbulence: 0.9, meniscus_color: "#fde68a" } },
      { id: "weir_plate", name: "Oil Overflow Weir", op: "plate", material: "dark_steel", pos: ["$in.tan_len_mm * 0.26", "-$in.od_mm * 0.5 + $in.od_mm * $in.weir_frac * 0.48", 0], explode: [0, 900, 600], geom: { width: 120, height: "$in.od_mm * $in.weir_frac * 0.96", depth: "$in.od_mm * 0.78" } },
      { id: "oil_chamber_pool", name: "Oil Chamber Pool", op: "fluid_volume", material: "oil", clippable: true, pos: ["$in.tan_len_mm * 0.41", 0, 0], geom: { container_shape: "cylinder_x", width: "$in.tan_len_mm * 0.28 + $in.od_mm * 0.36", max_height: "$in.od_mm", depth: "$in.od_mm", vessel_radius: "$in.od_mm * 0.482", tan_half_len: "$in.tan_len_mm * 0.08", bottom_frac: 0.02, top_frac: 0.34, turbulence: 0.35, meniscus_color: "#fde68a" } },
      { id: "weir_spill", name: "Oil Weir Spill Cascade", op: "tube", material: "oil_flow", pos: [0, 0, 0], geom: { radius: 135, corner_mode: "catmull_rom", tubular_segments: 24, closed: false, points: [["$in.tan_len_mm * 0.24", "($in.weir_frac - 0.5) * $in.od_mm * 0.94", 0], ["$in.tan_len_mm * 0.28", "($in.weir_frac - 0.48) * $in.od_mm * 0.95", 0], ["$in.tan_len_mm * 0.32", "-$in.od_mm * 0.05", 0], ["$in.tan_len_mm * 0.34", "-$in.od_mm * 0.22", 0]] } },
      { id: "mist_pad", name: "Mist Extractor (Demister Pad)", op: "mesh_grid", material: "mesh", when: "$in.has_mist_pad", pos: ["$in.tan_len_mm * 0.36", "$in.od_mm * 0.24", 0], explode: [600, 900, 600], geom: { width: 480, height: "$in.od_mm * 0.44", depth: "$in.od_mm * 0.66" } },
      { id: "gas_outlet", name: "Gas Outlet Nozzle", op: "cylinder", material: "dark_steel", pos: ["$in.tan_len_mm * 0.5 + $in.od_mm * 0.52", "$in.od_mm * 0.2", 0], rot_deg: [0, 0, 90], explode: [1200, 0, 0], geom: { radius: "$in.nozzle_od_mm * 0.46", height: "$in.od_mm * 0.62" } },
      { id: "water_outlet", name: "Bottom Water Outlet", op: "cylinder", material: "dark_steel", pos: ["$in.tan_len_mm * 0.16", "-$in.od_mm * 0.56", 0], explode: [0, -1000, 0], geom: { radius: "$in.nozzle_od_mm * 0.38", height: "$in.od_mm * 0.42" } },
      { id: "oil_outlet", name: "Bottom Oil Outlet", op: "cylinder", material: "dark_steel", pos: ["$in.tan_len_mm * 0.39", "-$in.od_mm * 0.56", 0], explode: [0, -1000, 0], geom: { radius: "$in.nozzle_od_mm * 0.38", height: "$in.od_mm * 0.42" } },
      { id: "relief_nozzle", name: "Top PSV Nozzle", op: "cylinder", material: "dark_steel", pos: ["$in.tan_len_mm * 0.15", "$in.od_mm * 0.58", 0], explode: [0, 1000, 0], geom: { radius: "$in.nozzle_od_mm * 0.34", height: "$in.od_mm * 0.38" } },
    ],
    sockets: {
      inlet: { role: "INLET", pos: ["-$in.tan_len_mm * 0.5 - $in.od_mm * 0.85", 0, 0], dir: [-1, 0, 0], bore_mm: "$in.nozzle_od_mm", node_part: "inlet_nozzle" },
      baffle_zone: { role: "INTERNAL", pos: ["-$in.tan_len_mm * 0.39", 0, 0], dir: [1, 0, 0], bore_mm: "$in.od_mm * 0.5", node_part: "inlet_baffle" },
      water_outlet: { role: "DRAIN", pos: ["$in.tan_len_mm * 0.16", "-$in.od_mm * 0.77", 0], dir: [0, -1, 0], bore_mm: "$in.nozzle_od_mm * 0.76", node_part: "water_outlet" },
      oil_outlet: { role: "OUTLET", pos: ["$in.tan_len_mm * 0.39", "-$in.od_mm * 0.77", 0], dir: [0, -1, 0], bore_mm: "$in.nozzle_od_mm * 0.76", node_part: "oil_outlet" },
      gas_outlet: { role: "OUTLET", pos: ["$in.tan_len_mm * 0.5 + $in.od_mm * 0.82", "$in.od_mm * 0.2", 0], dir: [1, 0, 0], bore_mm: "$in.nozzle_od_mm * 0.9", node_part: "gas_outlet" },
      relief_top: { role: "RELIEF", pos: ["$in.tan_len_mm * 0.15", "$in.od_mm * 0.77", 0], dir: [0, 1, 0], bore_mm: "$in.nozzle_od_mm * 0.68", node_part: "relief_nozzle" },
      demister_bottom: { role: "INTERNAL", pos: ["$in.tan_len_mm * 0.36", "$in.od_mm * 0.04", 0], dir: [0, -1, 0], bore_mm: "$in.od_mm * 0.35", node_part: "mist_pad" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "hx.shell_tube@1", title: "Shell & Tube Heat Exchanger (Cutaway Bundle + Dual Nozzle Pairs)", uxml_type: "HEAT_EXCHANGER",
    inputs_schema: {
      shell_od_mm: { type: "number", label: "Shell OD", unit: "mm", min: 500, max: 3600, step: 50, default: 1200 },
      tube_len_mm: { type: "number", label: "Tube Bundle Length", unit: "mm", min: 1500, max: 9000, step: 100, default: 4000 },
      nozzle_od_mm: { type: "number", label: "Nozzle OD", unit: "mm", min: 80, max: 600, step: 20, default: 220 },
      baffle_count: { type: "integer", label: "Shell Baffles", unit: "count", min: 2, max: 10, step: 1, default: 4 },
    },
    materials: [
      { id: "shell", preset: "steel", color: "#94a3b8", metalness: 0.56, roughness: 0.34, opacity: 0.44 },
      { id: "tubes", preset: "anodized", color: "#0284c7", metalness: 0.68, roughness: 0.28, opacity: 1.0 },
      { id: "baffle", preset: "steel", color: "#334155", metalness: 0.72, roughness: 0.32, opacity: 1.0 },
    ],
    parts: [
      { id: "shell_body", name: "HX Outer Shell", op: "capsule", material: "shell", clippable: true, pos: [0, 0, 0], rot_deg: [0, 0, 90], explode: [0, 0, -1400], geom: { radius: "$in.shell_od_mm * 0.5", length: "$in.tube_len_mm" } },
      { id: "tube_bundle", name: "Inner Tube Bundle", op: "cylinder", material: "tubes", pos: [0, 0, 0], rot_deg: [0, 0, 90], explode: [0, 600, 0], geom: { radius: "$in.shell_od_mm * 0.28", height: "$in.tube_len_mm * 0.94" } },
      { id: "baffle", name: "Segmental Baffle", op: "plate", material: "baffle", pos: ["-$in.tube_len_mm * 0.32", 0, 0], repeat: { mode: "linear", count: "$in.baffle_count", step_pos: ["$in.tube_len_mm * 0.64 / max($in.baffle_count - 1, 1)", 0, 0] }, geom: { width: 80, height: "$in.shell_od_mm * 0.72", depth: "$in.shell_od_mm * 0.78" } },
      { id: "shell_in_noz", name: "Shell Inlet Nozzle", op: "cylinder", material: "baffle", pos: ["-$in.tube_len_mm * 0.34", "$in.shell_od_mm * 0.62", 0], geom: { radius: "$in.nozzle_od_mm * 0.5", height: "$in.shell_od_mm * 0.42" } },
      { id: "shell_out_noz", name: "Shell Outlet Nozzle", op: "cylinder", material: "baffle", pos: ["$in.tube_len_mm * 0.34", "-$in.shell_od_mm * 0.62", 0], geom: { radius: "$in.nozzle_od_mm * 0.5", height: "$in.shell_od_mm * 0.42" } },
      { id: "tube_in_noz", name: "Tube Side Inlet", op: "cylinder", material: "tubes", pos: ["-$in.tube_len_mm * 0.5 - $in.shell_od_mm * 0.46", 0, 0], rot_deg: [0, 0, 90], geom: { radius: "$in.nozzle_od_mm * 0.46", height: "$in.shell_od_mm * 0.48" } },
      { id: "tube_out_noz", name: "Tube Side Outlet", op: "cylinder", material: "tubes", pos: ["$in.tube_len_mm * 0.5 + $in.shell_od_mm * 0.46", 0, 0], rot_deg: [0, 0, 90], geom: { radius: "$in.nozzle_od_mm * 0.46", height: "$in.shell_od_mm * 0.48" } },
    ],
    sockets: {
      shell_in: { role: "INLET", pos: ["-$in.tube_len_mm * 0.34", "$in.shell_od_mm * 0.83", 0], dir: [0, 1, 0], bore_mm: "$in.nozzle_od_mm", node_part: "shell_in_noz" },
      shell_out: { role: "OUTLET", pos: ["$in.tube_len_mm * 0.34", "-$in.shell_od_mm * 0.83", 0], dir: [0, -1, 0], bore_mm: "$in.nozzle_od_mm", node_part: "shell_out_noz" },
      tube_in: { role: "INLET", pos: ["-$in.tube_len_mm * 0.5 - $in.shell_od_mm * 0.7", 0, 0], dir: [-1, 0, 0], bore_mm: "$in.nozzle_od_mm * 0.92", node_part: "tube_in_noz" },
      tube_out: { role: "OUTLET", pos: ["$in.tube_len_mm * 0.5 + $in.shell_od_mm * 0.7", 0, 0], dir: [1, 0, 0], bore_mm: "$in.nozzle_od_mm * 0.92", node_part: "tube_out_noz" },
    },
    sim_template: {
      compartments: [
        { local_id: "shell_side", label: "HX Hot Shell", capacity: 60, initial_inventory: 36, potential_min: 0, potential_max: 12, scalars: { temp: 96 } },
        { local_id: "tube_side", label: "HX Cold Tubes", capacity: 60, initial_inventory: 32, potential_min: 0, potential_max: 12, scalars: { temp: 24 } },
      ],
      internal_links: [
        { local_id: "wall_hx", kind: "heat_transfer", exchange_scalar: "temp", from: "shell_side", to: "tube_side", conductance: 4.8 },
      ],
      socket_to_compartment: { shell_in: "shell_side", shell_out: "shell_side", tube_in: "tube_side", tube_out: "tube_side" },
      part_bindings: { shell_body: { compartment: "shell_side", field_scalar: "temp", colormap: "thermal", min: 20, max: 120, strength: 0.65 } },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "valve.control_globe@1", title: "Pneumatic Globe Control Valve (Modulating Stem & Actuator)", uxml_type: "VALVE",
    inputs_schema: {
      body_od_mm: { type: "number", label: "Body OD", unit: "mm", min: 100, max: 800, step: 20, default: 280 },
      stem_h_mm: { type: "number", label: "Yoke / Stem Height", unit: "mm", min: 240, max: 1200, step: 20, default: 560 },
    },
    materials: [
      { id: "body", preset: "steel", color: "#475569", metalness: 0.72, roughness: 0.3, opacity: 1.0 },
      { id: "actuator", preset: "anodized", color: "#f59e0b", metalness: 0.55, roughness: 0.32, opacity: 1.0, edge_outline: true },
      { id: "stem", preset: "steel", color: "#cbd5e1", metalness: 0.85, roughness: 0.2, opacity: 1.0 },
    ],
    parts: [
      { id: "valve_body", name: "Globe Valve Body", op: "capsule", material: "body", clippable: true, pos: [0, 0, 0], rot_deg: [0, 0, 90], geom: { radius: "$in.body_od_mm * 0.55", length: "$in.body_od_mm * 1.6" } },
      { id: "bonnet", name: "Bonnet Neck", op: "cylinder", material: "body", pos: [0, "$in.body_od_mm * 0.7", 0], geom: { radius: "$in.body_od_mm * 0.26", height: "$in.body_od_mm * 0.8" } },
      { id: "plug_stem", name: "Modulating Valve Stem", op: "cylinder", material: "stem", pos: [0, "$in.stem_h_mm * 0.65", 0], explode: [0, 600, 0], geom: { radius: "$in.body_od_mm * 0.1", height: "$in.stem_h_mm * 0.85" } },
      { id: "diaphragm_case", name: "Pneumatic Diaphragm Actuator", op: "cylinder", material: "actuator", pos: [0, "$in.stem_h_mm + $in.body_od_mm * 0.5", 0], explode: [0, 900, 0], geom: { radius: "$in.body_od_mm * 0.75", height: "$in.body_od_mm * 0.48" } },
    ],
    sockets: {
      inlet: { role: "INLET", pos: ["-$in.body_od_mm * 1.35", 0, 0], dir: [-1, 0, 0], bore_mm: "$in.body_od_mm", node_part: "valve_body" },
      outlet: { role: "OUTLET", pos: ["$in.body_od_mm * 1.35", 0, 0], dir: [1, 0, 0], bore_mm: "$in.body_od_mm", node_part: "valve_body" },
      actuator_top: { role: "CONTROL_SIGNAL", pos: [0, "$in.stem_h_mm + $in.body_od_mm * 0.74", 0], dir: [0, 1, 0], bore_mm: 80, node_part: "diaphragm_case" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "vessel.horizontal_drum@1", title: "Horizontal Knockout / Reflux Drum", uxml_type: "VESSEL_HORIZONTAL",
    inputs_schema: {
      od_mm: { type: "number", label: "Drum OD", unit: "mm", min: 800, max: 5000, step: 100, default: 2200 },
      tan_len_mm: { type: "number", label: "Length", unit: "mm", min: 1500, max: 12000, step: 100, default: 4400 },
      nozzle_od_mm: { type: "number", label: "Nozzle OD", unit: "mm", min: 100, max: 800, step: 25, default: 280 },
    },
    materials: [
      { id: "shell", preset: "steel", color: "#cbd5e1", metalness: 0.56, roughness: 0.36, opacity: 0.46 },
      { id: "nozzle", preset: "steel", color: "#334155", metalness: 0.72, roughness: 0.32, opacity: 1.0 },
      { id: "liquid", preset: "fluid", color: "#0284c7", metalness: 0.06, roughness: 0.16, opacity: 0.84, wave_amp: 0.04, wave_speed: 1.3 },
    ],
    parts: [
      { id: "shell", name: "Horizontal Drum Shell", op: "capsule", material: "shell", clippable: true, rot_deg: [0, 0, 90], geom: { radius: "$in.od_mm * 0.5", length: "$in.tan_len_mm" } },
      { id: "fluid_body", name: "Drum Liquid Level", op: "fluid_volume", material: "liquid", clippable: true, geom: { container_shape: "cylinder_x", width: "$in.tan_len_mm * 0.86", max_height: "$in.od_mm", depth: "$in.od_mm", vessel_radius: "$in.od_mm * 0.48", tan_half_len: "$in.tan_len_mm * 0.4", bottom_frac: 0.02, top_frac: 0.45 } },
      { id: "inlet_noz", name: "Feed Nozzle", op: "cylinder", material: "nozzle", pos: ["-$in.tan_len_mm * 0.5 - $in.od_mm * 0.45", 0, 0], rot_deg: [0, 0, 90], geom: { radius: "$in.nozzle_od_mm * 0.5", height: "$in.od_mm * 0.5" } },
      { id: "vapor_noz", name: "Overhead Vapor Nozzle", op: "cylinder", material: "nozzle", pos: ["$in.tan_len_mm * 0.3", "$in.od_mm * 0.62", 0], geom: { radius: "$in.nozzle_od_mm * 0.45", height: "$in.od_mm * 0.4" } },
      { id: "liquid_noz", name: "Bottom Liquid Draw", op: "cylinder", material: "nozzle", pos: ["$in.tan_len_mm * 0.25", "-$in.od_mm * 0.62", 0], geom: { radius: "$in.nozzle_od_mm * 0.4", height: "$in.od_mm * 0.4" } },
    ],
    sockets: {
      inlet: { role: "INLET", pos: ["-$in.tan_len_mm * 0.5 - $in.od_mm * 0.7", 0, 0], dir: [-1, 0, 0], bore_mm: "$in.nozzle_od_mm", node_part: "inlet_noz" },
      vapor_outlet: { role: "OUTLET", pos: ["$in.tan_len_mm * 0.3", "$in.od_mm * 0.82", 0], dir: [0, 1, 0], bore_mm: "$in.nozzle_od_mm * 0.9", node_part: "vapor_noz" },
      liquid_outlet: { role: "DRAIN", pos: ["$in.tan_len_mm * 0.25", "-$in.od_mm * 0.82", 0], dir: [0, -1, 0], bore_mm: "$in.nozzle_od_mm * 0.8", node_part: "liquid_noz" },
      relief: { role: "RELIEF", pos: [0, "$in.od_mm * 0.65", 0], dir: [0, 1, 0], bore_mm: "$in.nozzle_od_mm * 0.7", node_part: "shell" },
    },
  },
  {
    schema_version: "macro-geom-v1", macro_id: "column.distillation@1", title: "Tray Distillation Column (Cutaway Trays + Top/Bottom Draws)", uxml_type: "VESSEL_VERTICAL",
    inputs_schema: {
      od_mm: { type: "number", label: "Column OD", unit: "mm", min: 800, max: 4500, step: 100, default: 1600 },
      height_mm: { type: "number", label: "Tangent Height", unit: "mm", min: 3000, max: 18000, step: 250, default: 6800 },
      tray_count: { type: "integer", label: "Tray Stages", unit: "trays", min: 3, max: 16, step: 1, default: 6 },
    },
    materials: [
      { id: "shell", preset: "steel", color: "#94a3b8", metalness: 0.56, roughness: 0.36, opacity: 0.44 },
      { id: "tray", preset: "steel", color: "#475569", metalness: 0.72, roughness: 0.32, opacity: 1.0 },
    ],
    parts: [
      { id: "col_shell", name: "Distillation Column Shell", op: "capsule", material: "shell", clippable: true, pos: [0, 0, 0], geom: { radius: "$in.od_mm * 0.5", length: "$in.height_mm" } },
      { id: "tray_plate", name: "Distillation Tray", op: "cylinder", material: "tray", instanced: true, pos: [0, "-$in.height_mm * 0.36", 0], repeat: { mode: "linear", count: "$in.tray_count", step_pos: [0, "$in.height_mm * 0.72 / max($in.tray_count - 1, 1)", 0] }, geom: { radius: "$in.od_mm * 0.44", height: 70 } },
    ],
    sockets: {
      feed: { role: "INLET", pos: ["-$in.od_mm * 0.68", 0, 0], dir: [-1, 0, 0], bore_mm: 250, node_part: "col_shell" },
      overhead_vapor: { role: "OUTLET", pos: [0, "$in.height_mm * 0.5 + $in.od_mm * 0.65", 0], dir: [0, 1, 0], bore_mm: 280, node_part: "col_shell" },
      reflux_in: { role: "INLET", pos: ["$in.od_mm * 0.68", "$in.height_mm * 0.36", 0], dir: [1, 0, 0], bore_mm: 200, node_part: "col_shell" },
      bottoms_liquid: { role: "DRAIN", pos: [0, "-$in.height_mm * 0.5 - $in.od_mm * 0.65", 0], dir: [0, -1, 0], bore_mm: 250, node_part: "col_shell" },
    },
  },
];

export function buildGeomMacroCatalogSummary(customMacros: MacroGeomDef[] = []): Record<string, unknown>[] {
  const map = new Map<string, MacroGeomDef>();
  for (const m of BUILTIN_GEOM_MACROS) map.set(m.macro_id, m);
  for (const m of customMacros) map.set(m.macro_id, m);
  return Array.from(map.values()).map((m) => ({
    macro_id: m.macro_id, title: m.title,
    inputs: Object.fromEntries(Object.entries(m.inputs_schema).map(([k, v]) => [k, `${v.type} (${v.unit}${v.min !== undefined ? `, ${v.min}..${v.max}` : ""}, def=${String(v.default)})`])),
    sockets: Object.keys(m.sockets),
  }));
}
