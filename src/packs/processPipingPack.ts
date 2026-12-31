import {hydraulicProfile} from "./hydraulicProfile";
import { CLIP_MASK_MEP } from "../contracts/ir";
import { BUILTIN_GEOM_MACROS } from "../macros/geom/builtinGeomMacros";
import { BUILTIN_SIM_MACROS } from "../macros/sim/builtinSimMacros";
import { compileDeclarativeRouteStrategy } from "./declarativeRoutes";
import { escapeCsvCell } from "./declarativeExporters";
import type { DomainPackV2 } from "./types";

import blankStarter from "../../examples/blank_starter.scene.json";
import actuatorKf from "../../examples/demo_authored_actuator_kf.scene.json";
import cycloneDualMacro from "../../examples/demo_cyclone_dual_macro.scene.json";
import hxThermalSun from "../../examples/demo_hx_thermal_exchange_sun.scene.json";
import explainerTour from "../../examples/demo_multishot_explainer_tour.scene.json";
import processNetworkPid from "../../examples/demo_process_network_pid.scene.json";
import heatExchanger from "../../examples/demo_shell_tube_hx.scene.json";
import vesselRelief from "../../examples/demo_vessel_relief_cutaway.scene.json";
import pumpTemplate from "../../examples/template_centrifugal_pump.scene.json";
import valveTemplate from "../../examples/template_control_valve.scene.json";
import manifoldTemplate from "../../examples/template_curved_piping_manifold.scene.json";
import kodTemplate from "../../examples/template_knockout_drum.scene.json";

const insulatedPipeStrategy = compileDeclarativeRouteStrategy({
  kind: "insulated_pipe",
  label: "Insulated Process Header",
  path_mode: "orthogonal_fillet",
  section_kind: "jacketed_tube",
  material_preset: "steel",
  color: "#1e3a5f",
  jacket_color: "#e2e8f0",
  jacket_opacity: 0.42,
  flow_stripe: true,
  flow_color: "#fb923c",
  flow_speed: 1.8,
  clip_mask: CLIP_MASK_MEP,
  tags: ["layer:piping", "layer:insulation"],
  default_link: { kind: "flow", conductance: 3.8, one_way: true },
});

const PUMP_DRUM_SKID_MACRO: Record<string, unknown> = {
  schema_version: "macro-assembly-v1",
  provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
  title: "Pump-to-Drum Process Skid (Unified Dual-Macro + Socket Route)",
  units: { length: "mm" },
  instances: [
    { id: "P-301", name: "Feed Transfer Pump", macro_id: "pump.centrifugal@1", inputs: { volute_r_mm: 950, vane_count: 6, nozzle_od_mm: 273.1 }, pos_mm: [-4600, -900, 0] },
    { id: "V-101", name: "Horizontal Receiving Drum", macro_id: "vessel.horizontal@1", inputs: { od_mm: 2400, tan_len_mm: 4600, nozzle_od_mm: 273.1, has_mist_pad: true, baffle_count: 2 }, pos_mm: [2400, 100, 0] },
    { id: "PSV-101", name: "Spring Relief Valve", macro_id: "valve.relief@1", inputs: { body_od_mm: 240, spring_h_mm: 560, turns: 6 }, attach: { my_socket: "base", to_socket: "V-101.relief_top" } },
    { id: "FLG-DIS", name: "Pump Discharge Flange", macro_id: "flange.bolted@1", inputs: { pipe_od_mm: 240, flange_od_mm: 460, thickness_mm: 55, bolt_count: 8 }, attach: { my_socket: "face_a", to_socket: "P-301.discharge" } },
  ],
  socket_routes: [{
    line_no: "10-P-301-A1",
    from_socket: "P-301.discharge",
    to_socket: "V-101.inlet",
    od_mm: 273.1,
    bend_radius_mm: 410,
    stub_mm: 650,
    flow_param: "sim_p301_flow_ratio",
    flow_color: "#38bdf8",
    flow_speed: 1.7,
    inline_items: [
      { kind: "VALVE", id: "XV-301", at_leg: 1, offset_mm: 650, length_mm: 420, label: "XV-301 Isolation" },
      { kind: "SUPPORT", id: "S-301", support_kind: "REST_GUIDE", at_leg: 1, offset_mm: 1500, label: "S-301 REST+GUIDE" },
    ],
  }],
  sim_instances: [
    { id: "sim_p301", macro_id: "sim.rotary_pump_curve@1", inputs: { shutoff_head_bar: 9.2 }, socket_map: { suction: "P-301.suction", discharge: "P-301.discharge" }, part_map: { rotor_group: "P-301.rotor_group" } },
    { id: "sim_v101", macro_id: "sim.pressure_vessel_relief@1", inputs: { set_pressure_bar: 9.2, reset_pressure_bar: 8.1 }, socket_map: { inlet: "V-101.inlet", vapor_outlet: "V-101.vapor_outlet", vent_tip: "PSV-101.vent_tip" }, part_map: { fluid_body: "V-101.fluid_body", relief_spring: "PSV-101.spring_coil", status_lamp: "PSV-101.status_lamp", shell_bounds: "V-101.shell" } },
  ],
  animation_hints: { cutaway_axis: "z", storyboard_preset: "cutaway_walkthrough", duration_s: 12.0 },
};

export const PROCESS_PIPING_PACK: DomainPackV2 = {
  id: "process-piping",
  hydraulics: hydraulicProfile,
  version: "1.9.0",
  label: "Process Piping & Vessels",
  icon: "🏭",
  description: "Cyclones, horizontal drums, 3-phase separators, shell & tube HX, centrifugal pumps, bolted flanges, relief/control valves, and insulated/orthogonal piping.",
  audiences: ["studio"],
  routeKinds: ["pipe", "insulated_pipe"],
  routeStrategies: {
    insulated_pipe: insulatedPipeStrategy,
  },
  geomMacros: BUILTIN_GEOM_MACROS,
  simMacros: BUILTIN_SIM_MACROS,
  presets: [
    { id: "skid", label: "Demo: Pump-to-Drum Skid (Auto Socket Route + Spin + Relief)", icon: "🏭", kind: "macro", audiences: ["studio"], data: PUMP_DRUM_SKID_MACRO },
    { id: "proc_net", label: "Process Sim (Network + PID): Closed-Loop Surge Drum & Upsets", icon: "📈", kind: "ir", audiences: ["studio"], data: processNetworkPid as Record<string, unknown> },
    { id: "hx_sun", label: "HX Thermal Exchange + Solar Loop (Heat Transfer)", icon: "🔥", kind: "ir", audiences: ["studio"], data: hxThermalSun as Record<string, unknown> },
    { id: "cyclone", label: "Demo: Cyclone Dual-Macro (Revolve + Expr/Table1D)", icon: "🌀", kind: "ir", audiences: ["studio"], data: cycloneDualMacro as Record<string, unknown> },
    { id: "tour", label: "Demo: Multi-Shot Explainer Tour", icon: "🎥", kind: "ir", audiences: ["studio"], data: explainerTour as Record<string, unknown> },
    { id: "manifold", label: "Template: Curved Pipe Manifold", icon: "🔧", kind: "ir", audiences: ["studio"], data: manifoldTemplate as Record<string, unknown> },
    { id: "pump", label: "Template: Centrifugal Pump", icon: "⚙️", kind: "ir", audiences: ["studio"], data: pumpTemplate as Record<string, unknown> },
    { id: "valve", label: "Template: Control Valve", icon: "🎚️", kind: "ir", audiences: ["studio"], data: valveTemplate as Record<string, unknown> },
    { id: "kod", label: "Template: Knockout Drum", icon: "🛢️", kind: "ir", audiences: ["studio"], data: kodTemplate as Record<string, unknown> },
    { id: "actuator", label: "Demo: Keyframed Actuator", icon: "🔩", kind: "ir", audiences: ["studio"], data: actuatorKf as Record<string, unknown> },
    { id: "vessel", label: "Demo: Tank + Relief Valve", icon: "🎈", kind: "ir", audiences: ["studio"], data: vesselRelief as Record<string, unknown> },
    { id: "hx", label: "Demo: Heat Exchanger", icon: "♨️", kind: "ir", audiences: ["studio"], data: heatExchanger as Record<string, unknown> },
    { id: "blank", label: "Blank Starter", icon: "📄", kind: "ir", audiences: ["studio"], data: blankStarter as Record<string, unknown> },
  ],
  exporters: [
    {
      id: "process_telemetry_csv",
      label: "Process Line & Telemetry CSV",
      extension: "csv",
      exportScene: (scene, frame) => {
        const params = frame?.params ?? Object.fromEntries(scene.params.map((p) => [p.id, p.value]));
        const lines = [
          `# Process Telemetry Snapshot,${escapeCsvCell(scene.scene_id)},t=${(frame?.sim_time_s ?? 0).toFixed(2)}s`,
          "kind,id,label,value,unit",
          ...scene.params.map((p) => ["param", p.id, p.label, (params[p.id] ?? p.value).toFixed(4), p.unit].map(escapeCsvCell).join(",")),
          ...(scene.sim_network?.links ?? []).map((l) => ["link", l.id, l.label ?? l.id, (frame?.network_flows?.[l.id] ?? 0).toFixed(4), l.kind === "heat_transfer" ? "kW" : "u/s"].map(escapeCsvCell).join(",")),
        ];
        return { filename: `${scene.scene_id}_process_telemetry.csv`, mimeType: "text/csv", content: lines.join("\n") + "\n" };
      },
    },
  ],
};
