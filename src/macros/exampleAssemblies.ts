import type { MacroAssemblyV1 } from "./assemblyCompiler";
import type { MacroOperationsDocV1 } from "./operations";
import { buildAllGeomMacroCatalogSummary, buildAllSimMacroCatalogSummary, listDomainPacks } from "../packs";
import { listRouteStrategies } from "./socketRouter";
import type { MacroGeomDef } from "./geom/types";
import type { MacroSimDef } from "./sim/types";

export const EXAMPLE_MACRO_ASSEMBLIES: Record<string, { label: string; data: MacroAssemblyV1 }> = {
  pump_drum_skid: {
    label: "Pump-to-Drum Skid (Auto Socket Route + Spinning Impeller + Relief Sim)",
    data: {
      schema_version: "macro-assembly-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE", title: "Pump-to-Drum Process Skid (Unified Dual-Macro + Socket Route)", units: { length: "mm" },
      instances: [
        { id: "P-301", name: "Feed Transfer Pump", macro_id: "pump.centrifugal@1", inputs: { volute_r_mm: 950, vane_count: 6, nozzle_od_mm: 273.1 }, pos_mm: [-4600, -900, 0] },
        { id: "V-101", name: "Horizontal Receiving Drum", macro_id: "vessel.horizontal@1", inputs: { od_mm: 2400, tan_len_mm: 4600, nozzle_od_mm: 273.1, has_mist_pad: true, baffle_count: 2 }, pos_mm: [2400, 100, 0] },
        { id: "PSV-101", name: "Spring Relief Valve", macro_id: "valve.relief@1", inputs: { body_od_mm: 240, spring_h_mm: 560, turns: 6 }, attach: { my_socket: "base", to_socket: "V-101.relief_top" } },
        { id: "FLG-DIS", name: "Pump Discharge Flange", macro_id: "flange.bolted@1", inputs: { pipe_od_mm: 240, flange_od_mm: 460, thickness_mm: 55, bolt_count: 8 }, attach: { my_socket: "face_a", to_socket: "P-301.discharge" } },
      ],
      socket_routes: [{
        line_no: "10-P-301-A1", from_socket: "P-301.discharge", to_socket: "V-101.inlet", od_mm: 273.1, bend_radius_mm: 410, stub_mm: 650,
        flow_param: "sim_p301_flow_ratio", flow_color: "#38bdf8", flow_speed: 1.7,
        inline_items: [{ kind: "VALVE", id: "XV-301", at_leg: 1, offset_mm: 650, length_mm: 420, label: "XV-301 Isolation" }, { kind: "SUPPORT", id: "S-301", support_kind: "REST_GUIDE", at_leg: 1, offset_mm: 1500, label: "S-301 REST+GUIDE" }],
      }],
      sim_instances: [
        { id: "sim_p301", macro_id: "sim.rotary_pump_curve@1", inputs: { shutoff_head_bar: 9.2 }, socket_map: { suction: "P-301.suction", discharge: "P-301.discharge" }, part_map: { rotor_group: "P-301.rotor_group" } },
        { id: "sim_v101", macro_id: "sim.pressure_vessel_relief@1", inputs: { set_pressure_bar: 9.2, reset_pressure_bar: 8.1 }, socket_map: { inlet: "V-101.inlet", vapor_outlet: "V-101.vapor_outlet", vent_tip: "PSV-101.vent_tip" }, part_map: { fluid_body: "V-101.fluid_body", relief_spring: "PSV-101.spring_coil", status_lamp: "PSV-101.status_lamp", shell_bounds: "V-101.shell" } },
      ],
      animation_hints: { cutaway_axis: "z", storyboard_preset: "cutaway_walkthrough", duration_s: 12.0 },
    },
  },
  cyclone_dual_macro: {
    label: "Cyclone Separator + Quadratic ΔP & Efficiency Sim (Revolve + Expr + Table1D)",
    data: {
      schema_version: "macro-assembly-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE", title: "Cyclone Gas-Solids Separator (Dual-Macro)", units: { length: "mm" },
      instances: [
        { id: "CYC-101", name: "Primary Cyclone Separator", macro_id: "cyclone.separator@1", inputs: { body_od_mm: 1800, cyl_h_mm: 2100, cone_h_mm: 2400, vortex_od_mm: 680, inlet_w_mm: 460, cutaway: true }, pos_mm: [0, 200, 0] },
        { id: "FLG-TOP", name: "Vortex Outlet Bolted Flange", macro_id: "flange.bolted@1", inputs: { pipe_od_mm: 680, flange_od_mm: 980, thickness_mm: 75, bolt_count: 8 }, attach: { my_socket: "face_a", to_socket: "CYC-101.gas_outlet" } },
      ],
      sim_instances: [{ id: "sim_cyc", macro_id: "sim.cyclone_separation@1", inputs: { k_dp: 2.6, nominal_flow: 1.3 }, socket_map: { inlet: "CYC-101.inlet", gas_outlet: "CYC-101.gas_outlet", dust_underflow: "CYC-101.dust_underflow", vortex_core: "CYC-101.vortex_core" }, part_map: { shell_bounds: "CYC-101.body_shell" } }],
      animation_hints: { cutaway_axis: "z", storyboard_preset: "explainer_3shot", duration_s: 10.0 },
    },
  },
  vessel_relief_dual_macro: {
    label: "Horizontal Drum + Socket-Snapped Relief Valve + Bolted Flange + Hysteresis Sim",
    data: {
      schema_version: "macro-assembly-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE", title: "Pressurized Drum & Relief Valve (Dual-Macro)", units: { length: "mm" },
      instances: [
        { id: "V-101", name: "Horizontal Process Drum", macro_id: "vessel.horizontal@1", inputs: { od_mm: 2700, tan_len_mm: 5200, nozzle_od_mm: 340, has_mist_pad: true, baffle_count: 2 }, pos_mm: [0, 0, 0] },
        { id: "PSV-101", name: "Spring Relief Valve", macro_id: "valve.relief@1", inputs: { body_od_mm: 260, spring_h_mm: 620, turns: 6 }, attach: { my_socket: "base", to_socket: "V-101.relief_top" } },
        { id: "FLG-IN", name: "Inlet Bolted Flange", macro_id: "flange.bolted@1", inputs: { pipe_od_mm: 340, flange_od_mm: 580, thickness_mm: 65, bolt_count: 8 }, attach: { my_socket: "face_a", to_socket: "V-101.inlet" } },
      ],
      sim_instances: [{ id: "sim_v101", macro_id: "sim.pressure_vessel_relief@1", inputs: { set_pressure_bar: 9.2, reset_pressure_bar: 8.1 }, socket_map: { inlet: "V-101.inlet", vapor_outlet: "V-101.vapor_outlet", vent_tip: "PSV-101.vent_tip" }, part_map: { fluid_body: "V-101.fluid_body", relief_spring: "PSV-101.spring_coil", status_lamp: "PSV-101.status_lamp", shell_bounds: "V-101.shell" } }],
      animation_hints: { cutaway_axis: "z", storyboard_preset: "cutaway_walkthrough", duration_s: 12.0 },
    },
  },
  arch_cutaway_building: {
    label: "Arch Demo: 2-Story Cutaway Building (Instanced Columns + Stairs + HVAC Duct)",
    data: {
      schema_version: "macro-assembly-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
      title: "2-Story Architectural Cutaway (Instanced Columns + HVAC Duct)", units: { length: "mm" },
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
    },
  },
  mech_gantry_kinematics: {
    label: "Mech Demo: Linear Gantry + Meshed Spur Gear Drive",
    data: {
      schema_version: "macro-assembly-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
      title: "Linear Gantry & Coupled Gear Drive (Hard-Surface Kinematics)", units: { length: "mm" },
      instances: [
        { id: "G-01", name: "X-Axis Linear Gantry", macro_id: "mech.linear_gantry@1", inputs: { rail_len_mm: 4200, rail_w_mm: 260, carriage_w_mm: 560 }, pos_mm: [0, 200, 0] },
        { id: "GEAR-01", name: "Drive Spur Gear Pair", macro_id: "mech.gear_pair@1", inputs: { pitch_r_mm: 320, ratio: 1.75, face_w_mm: 180 }, pos_mm: [-2400, -900, 0] },
      ],
      socket_routes: [{ line_no: "TIE-01", route_kind: "structural_member", from_socket: "G-01.mount_left", to_socket: "GEAR-01.input_shaft", od_mm: 120, width_mm: 140, height_mm: 140 }],
      sim_instances: [{ id: "sim_mech", macro_id: "sim.mech_gantry_cycle@1", inputs: { stroke_m: 1.25, cycle_hz: 0.25 }, socket_map: { mount_left: "G-01.mount_left", tool_mount: "G-01.tool_mount" }, part_map: { carriage: "G-01.carriage_block", pinion: "GEAR-01.pinion_group", driven: "GEAR-01.driven_group" } }],
      animation_hints: { cutaway_axis: "z", storyboard_preset: "explainer_3shot", duration_s: 10.0 },
    },
  },
  kids_hydro_village: {
    label: "Kids Pack: Hydroelectric Dam -> Power Wire -> Eco-House",
    data: {
      schema_version: "macro-assembly-v1", provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
      title: "Kids STEM: Hydroelectric Dam Powering an Eco-House", units: { length: "mm" },
      instances: [
        { id: "DAM-1", name: "Hydro Dam", macro_id: "kids.hydro_dam@1", inputs: { dam_w_mm: 3400, dam_h_mm: 3000, turbine_r_mm: 650 }, pos_mm: [-2200, -1200, 0] },
        { id: "HOUSE-1", name: "Solar Eco-House", macro_id: "kids.solar_house@1", inputs: { width_mm: 2400, height_mm: 2100 }, pos_mm: [3600, -1200, 0] },
      ],
      socket_routes: [
        { line_no: "PWR-01", route_kind: "wire", from_socket: "DAM-1.power_out", to_socket: "HOUSE-1.power_in", od_mm: 160, flow_param: "rain_rate", flow_color: "#facc15", flow_speed: 2.2 },
      ],
      sim_instances: [{ id: "sim_hydro", macro_id: "sim.kids_hydro_power@1", socket_map: { water_out: "DAM-1.water_out", power_out: "DAM-1.power_out" }, part_map: { turbine: "DAM-1.turbine_group", bulb: "HOUSE-1.lamp_bulb" } }],
      animation_hints: { cutaway_axis: "z", storyboard_preset: "explainer_3shot", duration_s: 10.0 },
    },
  },
};

export const TWO_STAGE_BENCHMARKS: Record<string, { label: string; model: MacroAssemblyV1; operations: MacroOperationsDocV1 }> = {
  separator_3phase: {
    label: "3-Phase Separator Benchmark (Task 1 Model + Task 2 Kinetics/Lighting/Camera/FX)",
    model: {
      schema_version: "macro-assembly-v1",
      provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
      scene_id: "separator_3phase_benchmark",
      title: "3-Phase Horizontal Separator (Task 1 Geometry Model)",
      units: { length: "mm" },
      cutaway: { enabled: true, axis: "z", offset: 0.16, cap_fill: true, cap_color: "#64748b", cap_hatch: true },
      instances: [
        { id: "SEP-101", name: "3-Phase Horizontal Separator", macro_id: "vessel.separator_3phase@1", inputs: { od_mm: 2600, tan_len_mm: 6600, nozzle_od_mm: 340, water_frac: 0.29, oil_frac: 0.54, weir_frac: 0.56, has_mist_pad: true }, pos_mm: [0, 0, 0] },
        { id: "PSV-101", name: "Pressure Safety Valve", macro_id: "valve.relief@1", inputs: { body_od_mm: 240, spring_h_mm: 560, turns: 6 }, attach: { my_socket: "base", to_socket: "SEP-101.relief_top" } },
        { id: "FLG-IN", name: "Inlet Bolted Flange", macro_id: "flange.bolted@1", inputs: { pipe_od_mm: 340, flange_od_mm: 580, thickness_mm: 65, bolt_count: 8 }, attach: { my_socket: "face_a", to_socket: "SEP-101.inlet" } },
        { id: "FLG-GAS", name: "Gas Outlet Flange", macro_id: "flange.bolted@1", inputs: { pipe_od_mm: 306, flange_od_mm: 520, thickness_mm: 60, bolt_count: 8 }, attach: { my_socket: "face_a", to_socket: "SEP-101.gas_outlet" } },
      ],
    },
    operations: {
      schema_version: "macro-operations-v1",
      title: "Task 2 Derived Multiphase Kinetics, PSV Upset, Lighting & Camera",
      operations: [
        { op: "set_scene_meta", title: "3-Phase Separator Process Flow & PSV Relief", scope_notice: "2-Stage Agent Benchmark — illustrative separator separation, weir spill & PSV relief dynamics." },
        { op: "set_solver", patch: { fixed_dt_s: 0.016, max_substeps: 4, particle_capacity: 1400, rng_seed: 301, duration_s: 10.0, loop: true } },
        { op: "set_lighting", patch: { preset: "studio", env_intensity: 0.55, crease_edges: true, shadows: true } },
        { op: "set_cutaway", patch: { enabled: true, mode: "plane", axis: "z", offset: 0.16, cap_fill: true, cap_color: "#64748b", cap_hatch: true } },
        { op: "upsert_param", param: { id: "feed_flow", label: "Multiphase Feed Flow", unit: "x", value: 1.0, min: 0.0, max: 2.8, step: 0.05, provenance: "demo_illustrative", control: "slider" } },
        { op: "upsert_param", param: { id: "gas_blocked", label: "Gas Outlet Choke", unit: "bool", value: 0, min: 0, max: 1, step: 1, provenance: "demo_illustrative", control: "toggle" } },
        { op: "upsert_param", param: { id: "gas_out", label: "Gas Outlet Rate", unit: "x", value: 1.0, min: 0.0, max: 2.5, provenance: "demo_illustrative", control: "readonly" } },
        { op: "upsert_param", param: { id: "pressure_bar", label: "Separator Pressure (PI)", unit: "bar(g)", value: 6.4, min: 1.0, max: 14.0, provenance: "demo_illustrative", control: "readonly" } },
        { op: "upsert_param", param: { id: "relief_lift", label: "PSV Lift", unit: "frac", value: 0.0, min: 0.0, max: 1.0, provenance: "demo_illustrative", control: "readonly" } },
        { op: "upsert_param", param: { id: "water_level", label: "Water Phase Holdup", unit: "frac", value: 0.29, min: 0.1, max: 0.48, step: 0.01, provenance: "demo_illustrative", control: "slider" } },
        { op: "upsert_param", param: { id: "oil_level", label: "Oil Top Surface", unit: "frac", value: 0.54, min: 0.2, max: 0.78, provenance: "demo_illustrative", control: "readonly" } },
        { op: "upsert_param", param: { id: "inlet_turb", label: "Inlet Turbulence", unit: "x", value: 0.75, min: 0.0, max: 2.0, provenance: "demo_illustrative", control: "readonly" } },
        { op: "upsert_rule", rule: { id: "r_gas_out", kind: "expr", output_param: "gas_out", expression: "gas_blocked > 0.5 ? 0.1 : 1.05" } },
        { op: "upsert_rule", rule: { id: "r_press", kind: "integrator_balance", inlet_param: "feed_flow", outlet_param: "gas_out", relief_param: "relief_lift", output_param: "pressure_bar", gain: 2.6 } },
        { op: "upsert_rule", rule: { id: "r_psv", kind: "threshold_hysteresis", input_param: "pressure_bar", output_param: "relief_lift", set_high: 9.0, reset_low: 7.8, open_time_s: 0.25, close_time_s: 0.45 } },
        { op: "upsert_rule", rule: { id: "r_oil_lvl", kind: "expr", output_param: "oil_level", expression: "clamp(water_level + 0.22 + 0.04 * feed_flow, 0.22, 0.76)" } },
        { op: "upsert_rule", rule: { id: "r_turb", kind: "expr", output_param: "inlet_turb", expression: "clamp(0.45 * feed_flow + 0.4 * relief_lift, 0.1, 1.9)" } },
        { op: "patch_node", id: "SEP-101.water_phase", bindings_patch: { fill_param: "water_level", turbulence_param: "inlet_turb" } },
        { op: "patch_node", id: "SEP-101.oil_phase", bindings_patch: { base_level_param: "water_level", fill_param: "oil_level", turbulence_param: "inlet_turb" } },
        { op: "patch_node", id: "SEP-101.weir_spill", bindings_patch: { flow_param: "feed_flow" } },
        { op: "patch_node", id: "PSV-101.spring_coil", bindings_patch: { compress_param: "relief_lift" } },
        { op: "patch_node", id: "PSV-101.status_lamp", bindings_patch: { emissive_param: "relief_lift" } },
        { op: "upsert_collider", collider: { id: "baffle_col", kind: "baffle_deflect", center_part: "SEP-101.inlet_baffle", center: [-2.574, 0, 0], half_extents: [0.1, 0.73, 0.88], restitution: 0.4 } },
        { op: "upsert_collider", collider: { id: "drum_contain", kind: "cylinder_contain", center: [0, 0, 0], half_extents: [3.2, 1.24, 1.24], restitution: 0.25 } },
        { op: "upsert_collider", collider: { id: "sep_kill", kind: "kill_outside", center: [0, 0.5, 0], half_extents: [7.5, 5.5, 3.5], restitution: 0 } },
        { op: "upsert_emitter", emitter: { id: "em_feed_jet", origin_socket: "SEP-101.inlet", origin: [-3.9, 0, 0], jitter: [0.05, 0.14, 0.14], direction: [1, 0, 0], spread_deg: 14, speed_min: 2.8, speed_max: 3.9, rate_per_s: 95, life_s: 1.5, size: 0.085, phase_id: 0, color: "#0ea5e9", gravity: [0, -1.3, 0], drag: 0.22, rate_param: "feed_flow", speed_param: "feed_flow", style: "droplet" } },
        { op: "upsert_emitter", emitter: { id: "em_bubbles", origin: [-1.4, -0.7, 0], jitter: [1.4, 0.12, 0.25], direction: [0.25, 1, 0], spread_deg: 24, speed_min: 0.35, speed_max: 0.75, rate_per_s: 36, life_s: 1.7, size: 0.065, phase_id: 1, color: "#bae6fd", gravity: [0, 0.45, 0], drag: 0.3, rate_param: "feed_flow", style: "bubble" } },
        { op: "upsert_emitter", emitter: { id: "em_gas_wisp", origin: [-1.8, 0.65, 0], jitter: [0.4, 0.18, 0.22], direction: [1, 0.06, 0], spread_deg: 12, speed_min: 1.6, speed_max: 2.4, rate_per_s: 42, life_s: 1.8, size: 0.19, phase_id: 2, color: "#cbd5e1", gravity: [0, 0.08, 0], drag: 0.18, rate_param: "gas_out", speed_param: "gas_out", style: "wisp", glow: 0.15 } },
        { op: "upsert_emitter", emitter: { id: "em_demister_drip", origin_socket: "SEP-101.demister_bottom", origin: [2.38, 0.1, 0], jitter: [0.16, 0.03, 0.18], direction: [0, -1, 0], spread_deg: 8, speed_min: 0.4, speed_max: 0.9, rate_per_s: 28, life_s: 0.95, size: 0.07, phase_id: 3, color: "#f59e0b", gravity: [0, -2.4, 0], drag: 0.1, rate_param: "feed_flow", style: "droplet" } },
        { op: "upsert_emitter", emitter: { id: "em_psv_flare", origin_socket: "PSV-101.vent_tip", origin: [1.34, 2.36, 0], jitter: [0.06, 0.06, 0.06], direction: [0.18, 1, 0], spread_deg: 18, speed_min: 3.2, speed_max: 4.8, rate_per_s: 110, life_s: 0.95, size: 0.22, phase_id: 4, color: "#38bdf8", gravity: [0, 1.4, 0], drag: 0.65, rate_param: "relief_lift", speed_param: "relief_lift", style: "wisp", glow: 0.85 } },
        { op: "upsert_audio_cue", audio_cue: { id: "flow_turbulence", kind: "noise_rumble", param_id: "feed_flow", min_val: 0.1, max_val: 2.8, gain: 0.12, freq_hz: 190 } },
        { op: "upsert_audio_cue", audio_cue: { id: "psv_hiss", kind: "noise_hiss", param_id: "relief_lift", min_val: 0.05, max_val: 1.0, gain: 0.22, freq_hz: 2400 } },
        { op: "upsert_annotation", annotation: { id: "ann_baffle", kind: "label", text: "INLET BAFFLE", subtext: "Momentum Diverter", box_style: "card", color: "#38bdf8", anchor: [-2.57, 0.1, 0], offset_px: [-90, 88] } },
        { op: "upsert_annotation", annotation: { id: "ann_demister", kind: "label", text: "MIST EXTRACTOR", subtext: "Demister Pad", box_style: "card", color: "#eab308", anchor: [2.38, 0.62, 0], offset_px: [20, -68] } },
        { op: "upsert_annotation", annotation: { id: "ann_weir", kind: "label", text: "WEIR & OIL CHAMBER", subtext: "Gravity Spill", box_style: "card", color: "#f59e0b", anchor: [1.72, -0.1, 0], offset_px: [68, 72] } },
        { op: "upsert_annotation", annotation: { id: "ann_pi", kind: "gauge", text: "PI-101", unit: "bar", param_id: "pressure_bar", min: 1, max: 14, warn_at: 9.0, anchor_socket: "SEP-101.relief_top", anchor: [0.99, 2.0, 0], offset_px: [88, -28] } },
        { op: "upsert_annotation", annotation: { id: "ann_psv_active", kind: "badge", text: "PSV ACTIVATED", show_when_param: "relief_lift", show_threshold: 0.1, pulse: true, color: "#dc2626", anchor_socket: "PSV-101.vent_tip", anchor: [1.34, 2.36, 0], offset_px: [105, 16] } },
        { op: "upsert_annotation", annotation: { id: "ann_lc_loop", kind: "pid_link", text: "LC", route: "orthogonal", color: "#38bdf8", anchor: [-0.8, -0.35, 0], anchor_end: [1.05, -2.0, 0] } },
        { op: "upsert_annotation", annotation: { id: "ann_gas_flow", kind: "flow_arrow", text: "GAS PHASE", color: "#e2e8f0", anchor: [-1.4, 0.78, 0], anchor_end: [1.8, 0.78, 0] } },
        { op: "upsert_track", track: { id: "tr_feed_upset", target: "param.feed_flow", value_type: "scalar", keyframes: [{ t: 0.0, v: 1.0, ease: "linear" }, { t: 3.4, v: 1.15, ease: "ease_in_out_cubic" }, { t: 4.1, v: 2.65, ease: "ease_in_out_cubic" }, { t: 6.4, v: 2.65, ease: "linear" }, { t: 7.4, v: 0.95, ease: "ease_in_out_cubic" }, { t: 10.0, v: 1.0, ease: "linear" }] } },
        { op: "upsert_storyboard_shot", shot: { id: "s1_inlet", title: "1. Turbulent Inlet & Baffle Separation", caption: "Multiphase mixture impacts inlet baffle; water & oil stratify.", start_s: 0.0, end_s: 2.4, camera_position: [-2.4, 0.3, 6.2], camera_target: [-1.8, 0.0, 0.0], fov_deg: 36, ease: "ease_in_out_cubic" } },
        { op: "upsert_storyboard_shot", shot: { id: "s2_weir", title: "2. Weir Overflow & Demister Coalescence", caption: "Oil spills over weir; mist pad coalesces droplets from gas.", start_s: 2.4, end_s: 4.4, camera_position: [2.1, 0.25, 6.0], camera_target: [2.0, 0.0, 0.0], fov_deg: 35, ease: "ease_in_out_cubic" } },
        { op: "upsert_storyboard_shot", shot: { id: "s3_psv", title: "3. Overpressure Upset & PSV Relief", caption: "Surge exceeds 9.0 bar(g); PSV lifts and vents gas to flare.", start_s: 4.4, end_s: 7.0, camera_position: [1.1, 1.5, 6.2], camera_target: [1.0, 1.4, 0.0], fov_deg: 37, ease: "ease_in_out_cubic" } },
        { op: "upsert_storyboard_shot", shot: { id: "s4_overview", title: "4. 3-Phase Separator Process Flow Diagram", caption: "Full cutaway showing level control loops & three-phase outlets.", start_s: 7.0, end_s: 10.0, camera_position: [0.0, 0.65, 11.4], camera_target: [0.0, 0.1, 0.0], fov_deg: 38, ease: "ease_in_out_cubic" } },
        { op: "set_camera", patch: { path_mode: "catmull_rom_spline", mode: "authored" } },
      ],
    },
  },
};

export function buildStage1ModelAiPrompt(
  userBrief: string,
  customGeom: MacroGeomDef[] = []
): string {
  const packs = listDomainPacks().map((p) => `${p.id}`).join(", ");
  return `STAGE 1 (3D MODEL ONLY): Return ONLY valid JSON conforming strictly to schema_version "macro-assembly-v1".
Focus strictly on 3D physical equipment geometry, sockets, attach snaps, materials, and cutaway plane. Do NOT invent timeline keyframes, rules, or emitters in Stage 1 (Stage 2 derives those).
Available geom ops: group, box, cylinder, capsule, plate, torus, tube, coil, mesh_grid, fluid_volume (supports container_shape:"cylinder_x" with vessel_radius, tan_half_len, bottom_frac, top_frac, meniscus_color), revolve_profile, extrude_profile.
Available route_kind: ${listRouteStrategies().join(" | ")}. Active packs: ${packs}.
Available Built-In Geometry Macros:
${JSON.stringify(buildAllGeomMacroCatalogSummary(customGeom), null, 2)}
Also you may define inline custom "geom_macros":[...] following schema_version "macro-geom-v1" with meaningful parts[] and sockets{}.
User Request: ${userBrief.trim() || "Create a 3-Phase Horizontal Separator cutaway assembly with inlet baffle, water/oil layers, weir, mist extractor pad, and PSV."}`;
}

export function buildStage2DirectorAiPrompt(
  userBrief: string,
  currentScene?: {
    scene_id: string;
    title: string;
    nodes?: { id: string; kind: string; name: string }[];
    params?: { id: string; unit: string; value: number }[];
    annotations?: { id: string; text?: string }[];
  } | null,
  sockets: Record<string, { posScene: number[]; dirWorld: number[]; role: string }> = {}
): string {
  const nodeList = (currentScene?.nodes ?? []).slice(0, 32).map((n) => `${n.id}(${n.kind})`).join(", ");
  const sockList = Object.entries(sockets).slice(0, 24).map(([k, v]) => `${k}[${v.role}]@(${v.posScene.join(",")})`).join(", ");
  return `STAGE 2 (KINETICS + LIGHTING + CAMERA + MOTION): Return ONLY valid JSON conforming strictly to schema_version "macro-operations-v1".
Derive simulation physics (params, sim_network, rules incl. expr/table_1d/integrator_balance/threshold_hysteresis/pid), fluid/spring node bindings (bindings_patch: fill_param, base_level_param, turbulence_param, compress_param, emissive_param, flow_param), particle colliders (box_bounce, baffle_deflect, cylinder_contain, kill_outside) & styled emitters (style: sphere|droplet|wisp|bubble, glow), audio_cues, lighting (studio|daylight|blueprint, env_intensity, shadows), P&ID/callout annotations (label w/ box_style:"card", gauge, badge w/ pulse, pid_link w/ route:"orthogonal", flow_arrow), and camera/parameter timeline (upsert_track, upsert_storyboard_shot, set_camera w/ mode:"authored").
Active Stage-1 Model (${currentScene?.scene_id ?? "none"} — "${currentScene?.title ?? ""}"):
- Nodes: ${nodeList || "(none yet)"}
- Sockets: ${sockList || "(none yet)"}
User Motion & Simulation Brief: ${userBrief.trim() || "Derive multiphase separation flow, baffle splash deflection, PSV overpressure surge at t=4.2s, studio lighting, P&ID callouts, and 4-shot Catmull-Rom camera walkthrough."}`;
}

export function buildDualMacroAiPrompt(
  userBrief: string,
  customGeom: MacroGeomDef[] = [],
  customSim: MacroSimDef[] = [],
  currentScene?: {
    scene_id: string;
    title: string;
    nodes?: { id: string; kind: string; name: string }[];
    params?: { id: string; unit: string; value: number }[];
    annotations?: { id: string; text?: string }[];
    sim_network?: { compartments?: { id: string }[]; links?: { id: string }[] };
    joints?: { id: string; kind: string }[];
    timeline?: { tracks?: { id: string; target: string }[] };
  } | null
): string {
  const packs = listDomainPacks().map((p) => `${p.id} (${p.label})`).join(", ");
  const routeKinds = listRouteStrategies().join(" | ");
  const sceneCtx = currentScene
    ? `\nActive Scene Context (${currentScene.scene_id} — "${currentScene.title}"):\n` +
      `- Nodes: ${(currentScene.nodes ?? []).slice(0, 18).map((n) => `${n.id}(${n.kind})`).join(", ")}\n` +
      `- Params: ${(currentScene.params ?? []).slice(0, 18).map((p) => `${p.id}=${p.value}${p.unit}`).join(", ")}\n` +
      `- Annotations: ${(currentScene.annotations ?? []).slice(0, 12).map((a) => `${a.id}:"${a.text ?? ""}"`).join(", ")}\n` +
      `- Tracks: ${(currentScene.timeline?.tracks ?? []).slice(0, 10).map((t) => t.target).join(", ")}\n`
    : "";
  return `Return ONLY valid JSON conforming strictly to EITHER:
1) schema_version "macro-assembly-v1" (full scene + macro assembly):
   Supports: instances[], socket_routes[{line_no,route_kind,from_socket,to_socket,od_mm,width_mm,height_mm}], sim_instances[],
   plus optional full-platform blocks: solver, camera, cutaway{mode:"plane"|"box",axis,offset,box_min,box_max,affect_mask,cap_fill,cap_color,cap_hatch},
   lighting{preset:"studio"|"daylight"|"blueprint",sun_azimuth_deg,sun_elevation_deg,clay_mode,crease_edges,shadows},
   materials[{id,preset,color,hatch_pattern,edge_outline,flow_stripe}], nodes[], params[], rules[](incl. kind:"pid"),
   joints[{revolute|prismatic|gear_couple|explode_group|crank_slider|ik_2bone}],
   sim_network{compartments[],links[]}, scenarios[], emitters[], colliders[], annotations[](supports anchor_socket/anchor_part),
   audio_cues[], storyboard[], timeline{tracks[]}, and post-compile operations[].
2) schema_version "macro-operations-v1" (incremental operations on the current scene):
   { "schema_version": "macro-operations-v1", "operations": [ ... ] }
   Supported op values:
   set_scene_meta | set_solver | set_camera | set_cutaway | set_lighting |
   upsert_param | delete_param | upsert_rule | delete_rule | upsert_material | delete_material |
   upsert_node | patch_node{id,patch?,geom_patch?,bindings_patch?} | rename_node{id,new_id} | delete_node |
   upsert_annotation | delete_annotation | upsert_joint | delete_joint |
   upsert_compartment | delete_compartment | upsert_flow_link | delete_flow_link |
   upsert_scenario | delete_scenario | upsert_emitter | delete_emitter | upsert_collider | delete_collider |
   upsert_audio_cue | delete_audio_cue | upsert_storyboard_shot | delete_storyboard_shot |
   upsert_track | delete_track | upsert_keyframe | delete_keyframe | shift_keyframes{target?,target_prefix?,delta_t?,delta_v?} |
   batch_shift_nodes | patch_macro_instance | upsert_socket_route | delete_socket_route.
Active Domain Packs: ${packs}
Supported socket_routes[].route_kind: ${routeKinds}${sceneCtx}
User Request: ${userBrief.trim() || "Hydroelectric dam connected by electric wire to an eco-house."}
Geometry Macros (All Packs):
${JSON.stringify(buildAllGeomMacroCatalogSummary(customGeom), null, 2)}
Simulation Macros (All Packs):
${JSON.stringify(buildAllSimMacroCatalogSummary(customSim), null, 2)}
Rules: Use attach:{my_socket,to_socket} for 0mm snaps, INST.part FQN or raw node id in joints/timeline/patch_node, and acyclic expr/table_1d/pid rules.`;
}
