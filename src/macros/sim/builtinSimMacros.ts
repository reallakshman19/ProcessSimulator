import type { MacroSimDef } from "./types";

export const BUILTIN_SIM_MACROS: MacroSimDef[] = [
  {
    schema_version: "macro-sim-v1", macro_id: "sim.cyclone_separation@1", title: "Cyclone Vortex Pressure Drop & Collection Efficiency", required_sockets: ["inlet", "gas_outlet", "dust_underflow", "vortex_core"],
    inputs_schema: { k_dp: { type: "number", label: "Pressure-Drop Coeff", unit: "kPa/(u^2)", min: 0.2, max: 10.0, default: 2.4 }, nominal_flow: { type: "number", label: "Nominal Inlet Flow", unit: "x", min: 0.2, max: 2.5, default: 1.25 } },
    controls: [{ id: "inlet_flow", label: "Gas-Solids Feed Flow", unit: "x", value: "$in.nominal_flow", min: 0, max: 2.5, step: 0.05, control: "slider" }, { id: "dust_loading", label: "Solids Loading", unit: "x", value: 1.0, min: 0, max: 2.0, step: 0.05, control: "slider" }],
    states: [{ id: "delta_p_kpa", label: "Cyclone Delta-P", unit: "kPa", value: 3.5, min: 0, max: 25 }, { id: "sep_eff_pct", label: "Collection Efficiency", unit: "%", value: 86.0, min: 0, max: 100 }, { id: "dust_rate", label: "Underflow Dust Rate", unit: "x", value: 1.0, min: 0, max: 3 }],
    rules: [{ id: "r_dp", kind: "expr", output_param: "delta_p_kpa", expression: "$in.k_dp * inlet_flow ^ 2 + 0.35 * dust_loading" }, { id: "r_eff", kind: "table_1d", input_param: "inlet_flow", output_param: "sep_eff_pct", points: [[0, 10], [0.5, 62], [1, 86], [1.5, 94.5], [2.5, 97.5]] }, { id: "r_dust", kind: "expr", output_param: "dust_rate", expression: "inlet_flow * dust_loading * (sep_eff_pct / 100)" }],
    socket_bindings: [
      { kind: "emitter_at_socket", socket: "inlet", config: { id: "em_feed", flip_dir: true, speed_min: 2.4, speed_max: 3.6, spread_deg: 16, rate_per_s: 65, life_s: 1.6, size: 0.085, phase_id: 0, color: "#38bdf8", gravity: [0, -1.2, 0], drag: 0.18, rate_param: "inlet_flow", speed_param: "inlet_flow" } },
      { kind: "emitter_at_socket", socket: "gas_outlet", config: { id: "em_gas", speed_min: 2.2, speed_max: 3.4, spread_deg: 12, rate_per_s: 45, life_s: 1.1, size: 0.08, phase_id: 2, color: "#e2e8f0", gravity: [0, 0.8, 0], drag: 0.12, rate_param: "inlet_flow", speed_param: "inlet_flow" } },
      { kind: "emitter_at_socket", socket: "dust_underflow", config: { id: "em_dust", speed_min: 0.9, speed_max: 1.6, spread_deg: 14, rate_per_s: 55, life_s: 1.4, size: 0.09, phase_id: 1, color: "#f59e0b", gravity: [0, -2.8, 0], drag: 0.2, rate_param: "dust_rate", speed_param: "dust_rate" } },
      { kind: "collider_from_part", part: "shell_bounds", config: { kind: "kill_outside", margin: 3.8, restitution: 0 } },
      { kind: "instrument_at_socket", socket: "inlet", config: { kind: "gauge", text: "PDI-101", unit: "kPa", param_id: "delta_p_kpa", min: 0, max: 20, warn_at: 12, offset_px: [-95, -42] } },
      { kind: "instrument_at_socket", socket: "gas_outlet", config: { kind: "gauge", text: "EFF-101", unit: "%", param_id: "sep_eff_pct", min: 0, max: 100, warn_at: 96, offset_px: [95, -18] } },
      { kind: "instrument_at_socket", socket: "dust_underflow", config: { kind: "label", text: "DUST UNDERFLOW", subtext: "Socket-bound stream", offset_px: [95, 18] } },
      { kind: "audio_cue", config: { id: "cyclone_rumble", kind: "noise_rumble", param_id: "inlet_flow", min_val: 0, max_val: 2.5, gain: 0.14, freq_hz: 190 } },
    ],
  },
  {
    schema_version: "macro-sim-v1", macro_id: "sim.pressure_vessel_relief@1", title: "Pressurized Vessel Balance + Relief Hysteresis Loop", required_sockets: ["inlet", "vapor_outlet", "vent_tip"],
    inputs_schema: { set_pressure_bar: { type: "number", label: "Relief Set Pressure", unit: "bar(g)", min: 3, max: 15, default: 9.2 }, reset_pressure_bar: { type: "number", label: "Relief Reseat Pressure", unit: "bar(g)", min: 2, max: 14, default: 8.1 } },
    controls: [{ id: "inlet_flow", label: "Drum Feed Flow", unit: "x", value: 1.1, min: 0, max: 2.2, step: 0.05, control: "slider" }, { id: "outlet_blocked", label: "Block Vapor Outlet", unit: "bool", value: 0, min: 0, max: 1, step: 1, control: "toggle" }, { id: "liquid_level", label: "Liquid Holdup", unit: "frac", value: 0.42, min: 0.08, max: 0.85, step: 0.01, control: "slider" }],
    states: [{ id: "outlet_rate", label: "Outlet Flow", unit: "x", value: 1.1, min: 0, max: 2.2 }, { id: "pressure", label: "Vessel Pressure", unit: "bar(g)", value: 6.2, min: 1, max: 15 }, { id: "relief_lift", label: "Relief Lift", unit: "frac", value: 0, min: 0, max: 1 }],
    rules: [{ id: "r_out", kind: "expr", output_param: "outlet_rate", expression: "outlet_blocked > 0.5 ? 0 : 1.1" }, { id: "r_bal", kind: "integrator_balance", inlet_param: "inlet_flow", outlet_param: "outlet_rate", relief_param: "relief_lift", output_param: "pressure", gain: 2.2 }, { id: "r_hyst", kind: "threshold_hysteresis", input_param: "pressure", output_param: "relief_lift", set_high: 9.2, reset_low: 8.1, open_time_s: 0.25, close_time_s: 0.45 }],
    socket_bindings: [
      { kind: "emitter_at_socket", socket: "inlet", config: { id: "em_inlet", flip_dir: true, speed_min: 2.0, speed_max: 3.1, spread_deg: 22, rate_per_s: 60, life_s: 2.1, size: 0.085, phase_id: 0, color: "#38bdf8", gravity: [0, -1.6, 0], drag: 0.26, rate_param: "inlet_flow", speed_param: "inlet_flow" } },
      { kind: "emitter_at_socket", socket: "vent_tip", config: { id: "em_relief", speed_min: 3.2, speed_max: 5.0, spread_deg: 24, rate_per_s: 110, life_s: 0.9, size: 0.2, phase_id: 4, color: "#e2e8f0", gravity: [0, 1.4, 0], drag: 0.78, rate_param: "relief_lift", speed_param: "relief_lift" } },
      { kind: "drive_node", part: "fluid_body", config: { fill_param: "liquid_level" } },
      { kind: "drive_node", part: "relief_spring", config: { compress_param: "relief_lift" } },
      { kind: "drive_node", part: "status_lamp", config: { emissive_param: "relief_lift" } },
      { kind: "collider_from_part", part: "shell_bounds", config: { kind: "kill_outside", margin: 5.0, restitution: 0 } },
      { kind: "instrument_at_socket", socket: "vent_tip", config: { kind: "gauge", text: "PT-101", unit: "bar(g)", param_id: "pressure", min: 1, max: 14, warn_at: 9.2, offset_px: [95, -35] } },
      { kind: "instrument_at_socket", socket: "vent_tip", config: { kind: "badge", text: "RELIEF LIFTING", show_when_param: "relief_lift", show_threshold: 0.05, color: "#dc2626", offset_px: [78, 18] } },
      { kind: "audio_cue", config: { id: "relief_hiss", kind: "noise_hiss", param_id: "relief_lift", min_val: 0.02, max_val: 1.0, gain: 0.22, freq_hz: 2400 } },
    ],
  },
  {
    schema_version: "macro-sim-v1", macro_id: "sim.rotary_pump_curve@1", title: "Rotary Pump Affinity Curve + Continuous Impeller Spin", required_sockets: ["suction", "discharge"],
    inputs_schema: { shutoff_head_bar: { type: "number", label: "Shutoff Head", unit: "bar", min: 2, max: 30, default: 8.5 } },
    controls: [{ id: "speed_ratio", label: "Pump Speed (N/N0)", unit: "x", value: 1.0, min: 0, max: 1.6, step: 0.05, control: "slider" }, { id: "flow_ratio", label: "Pump Flow (Q/Q0)", unit: "x", value: 0.9, min: 0, max: 1.5, step: 0.05, control: "slider" }],
    states: [{ id: "discharge_bar", label: "Discharge Pressure", unit: "bar(g)", value: 6.8, min: 0, max: 35 }, { id: "pump_eff_pct", label: "Hydraulic Efficiency", unit: "%", value: 80, min: 0, max: 100 }],
    rules: [{ id: "r_head", kind: "expr", output_param: "discharge_bar", expression: "max(0, $in.shutoff_head_bar * speed_ratio ^ 2 - 2.1 * flow_ratio ^ 2)" }, { id: "r_eff", kind: "table_1d", input_param: "flow_ratio", output_param: "pump_eff_pct", points: [[0, 0], [0.5, 64], [1, 82], [1.3, 71], [1.5, 52]] }],
    socket_bindings: [
      { kind: "emitter_at_socket", socket: "suction", config: { id: "em_suc", flip_dir: true, speed_min: 1.8, speed_max: 2.6, spread_deg: 14, rate_per_s: 50, life_s: 1.3, size: 0.085, phase_id: 0, color: "#38bdf8", gravity: [0, 0, 0], drag: 0.08, rate_param: "flow_ratio", speed_param: "speed_ratio" } },
      { kind: "drive_node", part: "rotor_group", config: { spin_param: "speed_ratio", spin_axis: "z", spin_deg_per_s: -240 } },
      { kind: "instrument_at_socket", socket: "discharge", config: { kind: "gauge", text: "PT-301", unit: "bar(g)", param_id: "discharge_bar", min: 0, max: 20, warn_at: 14, offset_px: [-85, -30] } },
      { kind: "audio_cue", config: { id: "pump_hum", kind: "noise_rumble", param_id: "speed_ratio", min_val: 0, max_val: 1.6, gain: 0.14, freq_hz: 165 } },
    ],
  },
];

export function buildSimMacroCatalogSummary(customMacros: MacroSimDef[] = []): Record<string, unknown>[] {
  const map = new Map<string, MacroSimDef>();
  for (const m of BUILTIN_SIM_MACROS) map.set(m.macro_id, m);
  for (const m of customMacros) map.set(m.macro_id, m);
  return Array.from(map.values()).map((m) => ({ macro_id: m.macro_id, title: m.title, required_sockets: m.required_sockets, controls: m.controls.map((c) => `${c.id} (${c.unit})`), states: m.states.map((s) => `${s.id} (${s.unit})`) }));
}
