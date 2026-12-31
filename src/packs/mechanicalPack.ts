import { CLIP_MASK_STRUCTURE } from "../contracts/ir";
import type { DomainPackV2 } from "./types";

import ikCrankIr from "../../examples/demo_articulated_arm_ik_crank.scene.json";
import mechGantryIr from "../../examples/demo_mech_gantry_kinematics.scene.json";

const MECH_GANTRY_MACRO: Record<string, unknown> = {
  schema_version: "macro-assembly-v1",
  provenance: "AI_BLUEPRINT_ILLUSTRATIVE",
  title: "Linear Gantry & Coupled Gear Drive (Hard-Surface Kinematics)",
  units: { length: "mm" },
  instances: [
    { id: "G-01", name: "X-Axis Linear Gantry", macro_id: "mech.linear_gantry@1", inputs: { rail_len_mm: 4200, rail_w_mm: 260, carriage_w_mm: 560 }, pos_mm: [0, 200, 0] },
    { id: "GEAR-01", name: "Drive Spur Gear Pair", macro_id: "mech.gear_pair@1", inputs: { pitch_r_mm: 320, ratio: 1.75, face_w_mm: 180 }, pos_mm: [-2400, -900, 0] },
  ],
  socket_routes: [{ line_no: "TIE-01", route_kind: "structural_member", from_socket: "G-01.mount_left", to_socket: "GEAR-01.input_shaft", od_mm: 120, width_mm: 140, height_mm: 140 }],
  sim_instances: [{ id: "sim_mech", macro_id: "sim.mech_gantry_cycle@1", inputs: { stroke_m: 1.25, cycle_hz: 0.25 }, socket_map: { mount_left: "G-01.mount_left", tool_mount: "G-01.tool_mount" }, part_map: { carriage: "G-01.carriage_block", pinion: "GEAR-01.pinion_group", driven: "GEAR-01.driven_group" } }],
  animation_hints: { cutaway_axis: "z", storyboard_preset: "explainer_3shot", duration_s: 10.0 },
};

export const MECHANICAL_PACK: DomainPackV2 = {
  id: "mechanical",
  version: "1.9.0",
  label: "Mechanical Hard-Surface & Kinematics",
  icon: "⚙️",
  description: "Linear gantry rails, carriages, coupled spur gear sets, 2-bone analytic IK arms, crank-sliders, and cyclic hard-surface actuators.",
  audiences: ["studio", "kids"],
  routeKinds: ["structural_member"],
  geomMacros: [
    {
      schema_version: "macro-geom-v1", macro_id: "mech.linear_gantry@1", title: "Linear Actuator Rail & Sliding Carriage", uxml_type: "MECH_GANTRY",
      inputs_schema: { rail_len_mm: { type: "number", label: "Rail Length", unit: "mm", min: 600, max: 8000, step: 100, default: 3600 }, rail_w_mm: { type: "number", label: "Rail Width", unit: "mm", min: 80, max: 600, step: 20, default: 220 }, carriage_w_mm: { type: "number", label: "Carriage Length", unit: "mm", min: 150, max: 1200, step: 25, default: 520 } },
      materials: [{ id: "frame", preset: "anodized", color: "#475569", metalness: 0.72, roughness: 0.28, opacity: 1.0, edge_outline: true }, { id: "carriage", preset: "anodized", color: "#f59e0b", metalness: 0.55, roughness: 0.3, opacity: 1.0, edge_outline: true }, { id: "steel", preset: "steel", color: "#cbd5e1", metalness: 0.85, roughness: 0.2, opacity: 1.0 }],
      parts: [
        { id: "base_beam", name: "Extruded Rail Beam", op: "box", material: "frame", clippable: false, clip_mask: CLIP_MASK_STRUCTURE, tags: ["mech:frame"], pos: [0, 0, 0], geom: { width: "$in.rail_len_mm", height: "$in.rail_w_mm * 0.7", depth: "$in.rail_w_mm" } },
        { id: "lead_screw", name: "Ball Screw Shaft", op: "cylinder", material: "steel", clippable: false, clip_mask: CLIP_MASK_STRUCTURE, tags: ["mech:drive"], pos: [0, "$in.rail_w_mm * 0.45", 0], rot_deg: [0, 0, 90], geom: { radius: "$in.rail_w_mm * 0.14", height: "$in.rail_len_mm * 0.94" } },
        { id: "carriage_block", name: "Sliding Carriage", op: "box", material: "carriage", clippable: false, clip_mask: CLIP_MASK_STRUCTURE, tags: ["mech:carriage"], pos: [0, "$in.rail_w_mm * 0.65", 0], explode: [0, 700, 0], geom: { width: "$in.carriage_w_mm", height: "$in.rail_w_mm * 0.8", depth: "$in.rail_w_mm * 1.25" } },
      ],
      sockets: { mount_left: { role: "FRAME_MATE", pos: ["-$in.rail_len_mm * 0.5", 0, 0], dir: [-1, 0, 0], bore_mm: 160 }, mount_right: { role: "FRAME_MATE", pos: ["$in.rail_len_mm * 0.5", 0, 0], dir: [1, 0, 0], bore_mm: 160 }, tool_mount: { role: "TOOL_FLANGE", pos: [0, "$in.rail_w_mm * 1.05", 0], dir: [0, 1, 0], bore_mm: 140, node_part: "carriage_block" } },
    },
    {
      schema_version: "macro-geom-v1", macro_id: "mech.gear_pair@1", title: "Meshed Spur Gear Drive Assembly", uxml_type: "MECH_GEARS",
      inputs_schema: { pitch_r_mm: { type: "number", label: "Pinion Radius", unit: "mm", min: 80, max: 1000, step: 20, default: 320 }, ratio: { type: "number", label: "Gear Ratio", unit: "x", min: 1.0, max: 4.0, step: 0.25, default: 1.75 }, face_w_mm: { type: "number", label: "Face Width", unit: "mm", min: 40, max: 400, step: 10, default: 160 } },
      materials: [{ id: "pinion", preset: "anodized", color: "#38bdf8", metalness: 0.65, roughness: 0.28, opacity: 1.0, edge_outline: true }, { id: "driven", preset: "steel", color: "#94a3b8", metalness: 0.78, roughness: 0.25, opacity: 1.0, edge_outline: true }, { id: "hub", preset: "anodized", color: "#1e293b", metalness: 0.7, roughness: 0.35, opacity: 1.0 }],
      parts: [
        { id: "pinion_group", name: "Pinion Rotor", op: "group", pos: [0, 0, 0] },
        { id: "pinion_body", name: "Pinion Wheel", op: "cylinder", parent: "pinion_group", material: "pinion", pos: [0, 0, 0], rot_deg: [90, 0, 0], geom: { radius: "$in.pitch_r_mm", height: "$in.face_w_mm" } },
        { id: "pinion_key", name: "Pinion Index Bar", op: "box", parent: "pinion_group", material: "hub", pos: ["$in.pitch_r_mm * 0.45", 0, "$in.face_w_mm * 0.52"], geom: { width: "$in.pitch_r_mm * 0.75", height: "$in.pitch_r_mm * 0.16", depth: 36 } },
        { id: "driven_group", name: "Driven Gear Rotor", op: "group", pos: ["$in.pitch_r_mm * (1 + $in.ratio)", 0, 0] },
        { id: "driven_body", name: "Driven Wheel", op: "cylinder", parent: "driven_group", material: "driven", pos: [0, 0, 0], rot_deg: [90, 0, 0], geom: { radius: "$in.pitch_r_mm * $in.ratio", height: "$in.face_w_mm" } },
        { id: "driven_key", name: "Driven Index Bar", op: "box", parent: "driven_group", material: "hub", pos: ["-$in.pitch_r_mm * $in.ratio * 0.45", 0, "$in.face_w_mm * 0.52"], geom: { width: "$in.pitch_r_mm * $in.ratio * 0.75", height: "$in.pitch_r_mm * 0.18", depth: 36 } },
      ],
      sockets: { input_shaft: { role: "SHAFT", pos: [0, 0, "-$in.face_w_mm * 0.6"], dir: [0, 0, -1], bore_mm: 120, node_part: "pinion_group" }, output_shaft: { role: "SHAFT", pos: ["$in.pitch_r_mm * (1 + $in.ratio)", 0, "$in.face_w_mm * 0.6"], dir: [0, 0, 1], bore_mm: 140, node_part: "driven_group" } },
    },
  ],
  simMacros: [
    {
      schema_version: "macro-sim-v1", macro_id: "sim.mech_gantry_cycle@1", title: "Gantry Reciprocating Cycle & Pinion Drive",
      required_sockets: ["mount_left", "tool_mount"],
      inputs_schema: { stroke_m: { type: "number", label: "Stroke Half-Amp", unit: "m", min: 0.2, max: 3.0, default: 1.15 }, cycle_hz: { type: "number", label: "Cycle Frequency", unit: "Hz", min: 0.05, max: 1.5, default: 0.22 } },
      controls: [{ id: "drive_speed", label: "Drive Speed", unit: "x", value: 1.0, min: 0, max: 2.0, step: 0.05, control: "slider" }],
      states: [{ id: "carriage_x", label: "Carriage Travel", unit: "m", value: 0.0, min: -4.0, max: 4.0 }, { id: "motor_rpm", label: "Drive Motor RPM", unit: "rpm", value: 60.0, min: 0, max: 300 }],
      rules: [{ id: "r_stroke", kind: "sine_wave", output_param: "carriage_x", amplitude: "$in.stroke_m", frequency_hz: "$in.cycle_hz", bias: 0.0 }, { id: "r_rpm", kind: "expr", output_param: "motor_rpm", expression: "90 * drive_speed" }],
      socket_bindings: [
        { kind: "drive_node", part: "carriage", config: { translate_param: "carriage_x", translate_axis: "x", translate_scale: 1.0 } },
        { kind: "drive_node", part: "pinion", config: { spin_param: "drive_speed", spin_axis: "z", spin_deg_per_s: -180 } },
        { kind: "drive_node", part: "driven", config: { spin_param: "drive_speed", spin_axis: "z", spin_deg_per_s: 102.86 } },
        { kind: "instrument_at_socket", socket: "tool_mount", config: { kind: "badge", text: "CARRIAGE X", param_id: "carriage_x", unit: "m", color: "#f59e0b" } },
      ],
    },
  ],
  presets: [
    { id: "ik_crank", label: "Kinematics: 2-Bone Analytic IK Arm + Crank-Slider + Sun", icon: "🦾", kind: "ir", audiences: ["studio"], data: ikCrankIr as Record<string, unknown> },
    { id: "mech_macro", label: "Mech Pack: Linear Gantry + Spur Gear Pair", icon: "⚙️", kind: "macro", audiences: ["studio"], data: MECH_GANTRY_MACRO },
    { id: "mech_ir", label: "Mech IR: Coupled Gear & Prismatic Slider Joints", icon: "🔩", kind: "ir", audiences: ["studio"], data: mechGantryIr as Record<string, unknown> },
    { id: "robot", label: "Robot Arm & Piston", icon: "🤖", subtitle: "Move the claw + spin the crank!", kind: "ir", audiences: ["kids"], data: ikCrankIr as Record<string, unknown> },
  ],
};
