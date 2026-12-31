import type {
  AnnotationSpec,
  AudioCueSpec,
  ColliderSpec,
  EaseKind,
  EmitterSpec,
  KinematicJointSpec,
  MaterialPreset,
  MaterialSpec,
  NodeKind,
  NodeSpec,
  ParamSpec,
  RuleSpec,
  SceneIr,
  SimCompartmentSpec,
  SimFlowLinkSpec,
  SimScenarioSpec,
  StoryboardShotSpec,
  Vec3,
} from "../../contracts/ir";
import type { MacroAssemblyV1, MacroGeomDef, MacroPatchOperation, MacroSimDef } from "../../macros";

export type TableEntityTabId =
  | "nodes" | "annotations" | "params" | "rules" | "network" | "joints"
  | "scenarios" | "timeline" | "materials" | "fx" | "scene" | "macro";

export type TableSubTabId =
  | "default"
  | "compartments" | "links"
  | "emitters" | "colliders" | "audio_cues" | "storyboard"
  | "geom_instances" | "socket_routes" | "operations";

export type TableColumnType =
  | "text" | "number" | "integer" | "boolean" | "enum" | "color"
  | "vec2" | "vec3" | "clip_mask" | "tag_chips" | "kv_num" | "kv_str"
  | "table_points" | "vec3_points"
  | "node_ref" | "param_ref" | "material_ref" | "compartment_ref" | "dynamic_scalar_or_vec3"
  | "readonly";

export interface TableColumnDef {
  key: string;
  label: string;
  path: string;
  type: TableColumnType;
  widthPx?: number;
  min?: number;
  max?: number;
  step?: number;
  nullable?: boolean;
  options?: { value: string; label: string }[];
  readonly?: boolean;
  category?: string;
}

export interface TableRowItem {
  rowKey: string;
  id: string;
  raw: Record<string, unknown>;
}

export interface SingletonRowItem {
  id: string;
  label: string;
  path: string;
  type: TableColumnType;
  value: unknown;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  group: string;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function getAtPath(obj: unknown, path: string): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

export function setAtPathImmutable<T>(obj: T, path: string, val: unknown): T {
  const parts = path.split(".");
  const copy = clone(obj) as Record<string, unknown>;
  let cur: Record<string, unknown> = copy;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (!cur[k] || typeof cur[k] !== "object" || Array.isArray(cur[k])) {
      cur[k] = {};
    }
    cur = cur[k] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1];
  if (val === undefined) delete cur[leaf];
  else cur[leaf] = clone(val);
  return copy as T;
}

export const EASE_VALUES: EaseKind[] = ["linear", "step", "smoothstep", "ease_in_cubic", "ease_out_cubic", "ease_in_out_cubic", "spring_damped"];
export const MATERIAL_PRESETS: MaterialPreset[] = ["steel", "matte", "glass", "fluid", "emissive", "mesh", "concrete", "masonry", "timber", "plaster", "clay", "anodized"];
export const NODE_KIND_VALUES: NodeKind[] = ["group", "box", "cylinder", "capsule", "plate", "torus", "tube", "coil", "mesh_grid", "fluid_volume", "revolve_profile", "extrude_profile", "imported_mesh"];

const GEOM_FIELDS_BY_KIND: Record<string, { key: string; label: string; type: TableColumnType; step?: number; options?: { value: string; label: string }[] }[]> = {
  box: [
    { key: "width", label: "Width", type: "number", step: 0.05 },
    { key: "height", label: "Height", type: "number", step: 0.05 },
    { key: "depth", label: "Depth", type: "number", step: 0.05 },
  ],
  plate: [
    { key: "width", label: "Width", type: "number", step: 0.02 },
    { key: "height", label: "Height", type: "number", step: 0.05 },
    { key: "depth", label: "Depth", type: "number", step: 0.05 },
  ],
  mesh_grid: [
    { key: "width", label: "Width", type: "number", step: 0.05 },
    { key: "height", label: "Height", type: "number", step: 0.05 },
    { key: "depth", label: "Depth", type: "number", step: 0.05 },
  ],
  cylinder: [
    { key: "radius", label: "Radius", type: "number", step: 0.02 },
    { key: "radius_top", label: "R Top", type: "number", step: 0.02 },
    { key: "radius_bottom", label: "R Bot", type: "number", step: 0.02 },
    { key: "height", label: "Height", type: "number", step: 0.05 },
    { key: "eccentric_offset", label: "Ecc Offset", type: "vec2" },
  ],
  capsule: [
    { key: "radius", label: "Radius", type: "number", step: 0.05 },
    { key: "length", label: "Length", type: "number", step: 0.1 },
  ],
  torus: [
    { key: "radius", label: "Major R", type: "number", step: 0.05 },
    { key: "tube", label: "Tube R", type: "number", step: 0.02 },
  ],
  coil: [
    { key: "radius", label: "Radius", type: "number", step: 0.02 },
    { key: "height", label: "Height", type: "number", step: 0.05 },
    { key: "turns", label: "Turns", type: "integer", step: 1 },
  ],
  tube: [
    { key: "radius", label: "Tube R", type: "number", step: 0.02 },
    { key: "corner_mode", label: "Corner Mode", type: "enum", options: [{ value: "fillet_elbow", label: "fillet_elbow" }, { value: "catmull_rom", label: "catmull_rom" }] },
    { key: "bend_radius", label: "Bend R", type: "number", step: 0.05 },
    { key: "tubular_segments", label: "Segs", type: "integer", step: 4 },
    { key: "closed", label: "Closed", type: "boolean" },
    { key: "points", label: "Waypoints", type: "vec3_points" },
  ],
  fluid_volume: [
    { key: "container_shape", label: "Shape", type: "enum", options: [{ value: "box", label: "box" }, { value: "cylinder_x", label: "cylinder_x" }] },
    { key: "width", label: "Width", type: "number", step: 0.1 },
    { key: "max_height", label: "Max H", type: "number", step: 0.1 },
    { key: "depth", label: "Depth", type: "number", step: 0.1 },
    { key: "vessel_radius", label: "Vessel R", type: "number", step: 0.05 },
    { key: "tan_half_len", label: "Tan Half L", type: "number", step: 0.1 },
    { key: "bottom_frac", label: "Bot Frac", type: "number", step: 0.02 },
    { key: "top_frac", label: "Top Frac", type: "number", step: 0.02 },
    { key: "turbulence", label: "Turbulence", type: "number", step: 0.05 },
    { key: "meniscus_color", label: "Meniscus", type: "color" },
  ],
  revolve_profile: [
    { key: "segments", label: "Segs", type: "integer", step: 4 },
    { key: "phi_length_deg", label: "Phi Deg", type: "number", step: 15 },
    { key: "profile", label: "Profile [r,y]", type: "table_points" },
  ],
  extrude_profile: [
    { key: "depth", label: "Depth", type: "number", step: 0.02 },
    { key: "bevel", label: "Bevel", type: "number", step: 0.01 },
    { key: "shape", label: "Shape [x,y]", type: "table_points" },
  ],
};

export const TABLE_ENTITY_META: { id: TableEntityTabId; label: string; icon: string }[] = [
  { id: "nodes", label: "Nodes", icon: "📦" },
  { id: "annotations", label: "Tags & Gauges", icon: "🏷" },
  { id: "params", label: "Parameters", icon: "🎛" },
  { id: "rules", label: "Rules & PID", icon: "⚙" },
  { id: "network", label: "Sim Network", icon: "🌐" },
  { id: "joints", label: "Joints", icon: "🦾" },
  { id: "scenarios", label: "Scenarios", icon: "⚡" },
  { id: "timeline", label: "Timeline", icon: "⏱" },
  { id: "materials", label: "Materials", icon: "🎨" },
  { id: "fx", label: "FX & Tour", icon: "✨" },
  { id: "scene", label: "Cutaway & Sun", icon: "✂" },
  { id: "macro", label: "Macro Inputs", icon: "🧩" },
];

export function getColumnsForEntity(
  tab: TableEntityTabId,
  scene: SceneIr,
  subTab: TableSubTabId = "default",
  nodeKindFilter = "all",
  geomMacros: MacroGeomDef[] = []
): TableColumnDef[] {
  switch (tab) {
    case "nodes": {
      const base: TableColumnDef[] = [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 145 },
        { key: "name", label: "Name", path: "name", type: "text", widthPx: 160 },
        { key: "kind", label: "Kind", path: "kind", type: "enum", widthPx: 120, options: NODE_KIND_VALUES.map((k) => ({ value: k, label: k })) },
        { key: "parent_id", label: "Parent", path: "parent_id", type: "node_ref", nullable: true, widthPx: 130 },
        { key: "material_id", label: "Material", path: "material_id", type: "material_ref", nullable: true, widthPx: 130 },
        { key: "visible", label: "Vis", path: "visible", type: "boolean", widthPx: 50 },
        { key: "clippable", label: "Clip", path: "clippable", type: "boolean", widthPx: 50 },
        { key: "clip_mask", label: "Clip Mask", path: "clip_mask", type: "clip_mask", widthPx: 140 },
        { key: "position", label: "Position [x,y,z]", path: "position", type: "vec3", widthPx: 190 },
        { key: "rotation_deg", label: "Rot Deg [x,y,z]", path: "rotation_deg", type: "vec3", widthPx: 190 },
        { key: "scale", label: "Scale [x,y,z]", path: "scale", type: "vec3", widthPx: 180 },
        { key: "explode_vector", label: "Explode [x,y,z]", path: "explode_vector", type: "vec3", widthPx: 190, nullable: true },
        { key: "pivot", label: "Pivot [x,y,z]", path: "pivot", type: "vec3", widthPx: 190, nullable: true },
        { key: "tags", label: "Tags", path: "tags", type: "tag_chips", widthPx: 190 },
        { key: "reveal_axis", label: "Rev Axis", path: "reveal.axis", type: "enum", widthPx: 85, nullable: true, options: ["y", "-y", "x", "-x", "z", "-z"].map((a) => ({ value: a, label: a })) },
        { key: "reveal_progress", label: "Rev Prog", path: "reveal.progress", type: "number", widthPx: 85, min: 0, max: 1, step: 0.05 },
        { key: "instance_key", label: "Instance Key", path: "instance_key", type: "text", widthPx: 150, nullable: true },
      ];
      // Add dynamic geom.* fields relevant to filter or scene node kinds
      const targetKinds = nodeKindFilter !== "all" ? [nodeKindFilter] : Array.from(new Set(scene.nodes.map((n) => n.kind)));
      const seenGeom = new Set<string>();
      for (const k of targetKinds) {
        for (const gf of GEOM_FIELDS_BY_KIND[k] ?? []) {
          if (seenGeom.has(gf.key)) continue;
          seenGeom.add(gf.key);
          base.push({ key: `geom_${gf.key}`, label: `geom.${gf.key}`, path: `geom.${gf.key}`, type: gf.type, step: gf.step, options: gf.options, widthPx: gf.type.includes("points") || gf.type === "vec2" ? 180 : 105, category: "geom" });
        }
      }
      // Dynamic bindings
      const bindingCols: TableColumnDef[] = [
        { key: "b_spin_p", label: "bind.spin_param", path: "bindings.spin_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_spin_ax", label: "bind.spin_axis", path: "bindings.spin_axis", type: "enum", nullable: true, widthPx: 85, options: ["x", "y", "z"].map((v) => ({ value: v, label: v })) },
        { key: "b_spin_deg", label: "bind.spin_deg/s", path: "bindings.spin_deg_per_s", type: "number", step: 15, widthPx: 100 },
        { key: "b_fill_p", label: "bind.fill_param", path: "bindings.fill_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_base_p", label: "bind.base_level", path: "bindings.base_level_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_turb_p", label: "bind.turbulence", path: "bindings.turbulence_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_comp_p", label: "bind.compress", path: "bindings.compress_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_emis_p", label: "bind.emissive", path: "bindings.emissive_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_flow_p", label: "bind.flow", path: "bindings.flow_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_opa_p", label: "bind.opacity", path: "bindings.opacity_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_rev_p", label: "bind.reveal", path: "bindings.reveal_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "b_ph0", label: "phase_start_s", path: "bindings.phase_start_s", type: "number", step: 0.25, widthPx: 95 },
        { key: "b_ph1", label: "phase_end_s", path: "bindings.phase_end_s", type: "number", step: 0.25, widthPx: 95 },
        { key: "b_comp_id", label: "bind.comp_id", path: "bindings.compartment_id", type: "compartment_ref", nullable: true, widthPx: 125 },
        { key: "b_link_id", label: "bind.link_id", path: "bindings.link_id", type: "text", nullable: true, widthPx: 125 },
        { key: "b_field_p", label: "bind.field_param", path: "bindings.field_param", type: "param_ref", nullable: true, widthPx: 130 },
        { key: "b_field_cmap", label: "bind.colormap", path: "bindings.field_colormap", type: "text", nullable: true, widthPx: 110 },
        { key: "b_field_min", label: "bind.field_min", path: "bindings.field_min", type: "number", step: 1, widthPx: 90 },
        { key: "b_field_max", label: "bind.field_max", path: "bindings.field_max", type: "number", step: 1, widthPx: 90 },
        { key: "b_field_str", label: "bind.field_str", path: "bindings.field_strength", type: "number", min: 0, max: 1, step: 0.05, widthPx: 90 },
      ];
      return [...base, ...bindingCols];
    }
    case "annotations":
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 130, readonly: true },
        { key: "kind", label: "Kind", path: "kind", type: "enum", widthPx: 105, options: ["label", "badge", "gauge", "pid_link", "flow_arrow"].map((k) => ({ value: k, label: k })) },
        { key: "text", label: "Tag / Text", path: "text", type: "text", widthPx: 155 },
        { key: "subtext", label: "Subtext", path: "subtext", type: "text", widthPx: 145, nullable: true },
        { key: "param_id", label: "Param Ref", path: "param_id", type: "param_ref", nullable: true, widthPx: 130 },
        { key: "unit", label: "Unit", path: "unit", type: "text", widthPx: 75, nullable: true },
        { key: "min", label: "Min", path: "min", type: "number", widthPx: 75 },
        { key: "max", label: "Max", path: "max", type: "number", widthPx: 75 },
        { key: "warn_at", label: "Warn At", path: "warn_at", type: "number", widthPx: 80 },
        { key: "color", label: "Color", path: "color", type: "color", widthPx: 95 },
        { key: "box_style", label: "Box Style", path: "box_style", type: "enum", nullable: true, widthPx: 95, options: [{ value: "plain", label: "plain" }, { value: "card", label: "card" }] },
        { key: "route", label: "PID Route", path: "route", type: "enum", nullable: true, widthPx: 100, options: [{ value: "straight", label: "straight" }, { value: "orthogonal", label: "orthogonal" }] },
        { key: "pulse", label: "Pulse", path: "pulse", type: "boolean", widthPx: 65 },
        { key: "anchor", label: "Anchor [x,y,z]", path: "anchor", type: "vec3", widthPx: 185 },
        { key: "offset_px", label: "Offset [dx,dy]", path: "offset_px", type: "vec2", widthPx: 135 },
        { key: "show_when_param", label: "Show When", path: "show_when_param", type: "param_ref", nullable: true, widthPx: 130 },
        { key: "show_threshold", label: "Threshold", path: "show_threshold", type: "number", widthPx: 85 },
      ];
    case "params":
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 140, readonly: true },
        { key: "label", label: "Label", path: "label", type: "text", widthPx: 165 },
        { key: "unit", label: "Unit", path: "unit", type: "text", widthPx: 80 },
        { key: "control", label: "Control", path: "control", type: "enum", widthPx: 105, options: ["slider", "toggle", "readonly"].map((v) => ({ value: v, label: v })) },
        { key: "value", label: "Value", path: "value", type: "number", widthPx: 90, step: 0.05 },
        { key: "min", label: "Min", path: "min", type: "number", widthPx: 85, step: 0.1 },
        { key: "max", label: "Max", path: "max", type: "number", widthPx: 85, step: 0.1 },
        { key: "step", label: "Step", path: "step", type: "number", widthPx: 80, step: 0.01 },
        { key: "provenance", label: "Provenance", path: "provenance", type: "enum", widthPx: 135, options: ["user_authored", "demo_illustrative", "external_reference"].map((v) => ({ value: v, label: v })) },
      ];
    case "rules":
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 130, readonly: true },
        { key: "kind", label: "Kind", path: "kind", type: "enum", widthPx: 150, options: ["linear_map", "threshold_hysteresis", "clamp", "sine_wave", "integrator_balance", "expr", "table_1d", "pid"].map((k) => ({ value: k, label: k })) },
        { key: "output_param", label: "Output Param", path: "output_param", type: "param_ref", widthPx: 135 },
        { key: "input_param", label: "Input / PV", path: "input_param", type: "param_ref", nullable: true, widthPx: 135 },
        { key: "expression", label: "Expression (expr)", path: "expression", type: "text", widthPx: 230, nullable: true },
        { key: "setpoint_param", label: "SP Param (pid)", path: "setpoint_param", type: "param_ref", nullable: true, widthPx: 130 },
        { key: "setpoint", label: "SP Const", path: "setpoint", type: "number", widthPx: 85 },
        { key: "kp", label: "Kp", path: "kp", type: "number", widthPx: 75, step: 0.1 },
        { key: "ki", label: "Ki", path: "ki", type: "number", widthPx: 75, step: 0.05 },
        { key: "kd", label: "Kd", path: "kd", type: "number", widthPx: 75, step: 0.02 },
        { key: "bias", label: "Bias", path: "bias", type: "number", widthPx: 75, step: 0.05 },
        { key: "reverse_acting", label: "Rev Act", path: "reverse_acting", type: "boolean", widthPx: 70 },
        { key: "in_min", label: "in_min", path: "in_min", type: "number", widthPx: 80 },
        { key: "in_max", label: "in_max", path: "in_max", type: "number", widthPx: 80 },
        { key: "out_min", label: "out_min", path: "out_min", type: "number", widthPx: 80 },
        { key: "out_max", label: "out_max", path: "out_max", type: "number", widthPx: 80 },
        { key: "set_high", label: "set_high", path: "set_high", type: "number", widthPx: 85 },
        { key: "reset_low", label: "reset_low", path: "reset_low", type: "number", widthPx: 85 },
        { key: "open_time_s", label: "open_s", path: "open_time_s", type: "number", widthPx: 75 },
        { key: "close_time_s", label: "close_s", path: "close_time_s", type: "number", widthPx: 75 },
        { key: "points", label: "Table 1D Points", path: "points", type: "table_points", widthPx: 190 },
      ];
    case "network":
      if (subTab === "links") {
        return [
          { key: "id", label: "ID", path: "id", type: "text", widthPx: 125, readonly: true },
          { key: "label", label: "Label", path: "label", type: "text", widthPx: 150, nullable: true },
          { key: "kind", label: "Kind", path: "kind", type: "enum", widthPx: 120, options: [{ value: "flow", label: "flow" }, { value: "heat_transfer", label: "heat_transfer" }] },
          { key: "exchange_scalar", label: "Exch Scalar", path: "exchange_scalar", type: "text", nullable: true, widthPx: 100 },
          { key: "from_compartment", label: "From Comp", path: "from_compartment", type: "compartment_ref", widthPx: 130 },
          { key: "to_compartment", label: "To Comp", path: "to_compartment", type: "compartment_ref", widthPx: 130 },
          { key: "conductance", label: "Conductance", path: "conductance", type: "number", widthPx: 95, min: 0, step: 0.25 },
          { key: "exponent", label: "Exponent", path: "exponent", type: "number", widthPx: 85, min: 0.2, max: 2, step: 0.05 },
          { key: "delay_s", label: "Delay (s)", path: "delay_s", type: "number", widthPx: 85, min: 0, step: 0.05 },
          { key: "one_way", label: "One-Way", path: "one_way", type: "boolean", widthPx: 70 },
          { key: "opening_param", label: "Open Param", path: "opening_param", type: "param_ref", nullable: true, widthPx: 130 },
          { key: "opening_scale", label: "Open Scale", path: "opening_scale", type: "number", widthPx: 85, step: 0.01 },
          { key: "boost_param", label: "Boost Param", path: "boost_param", type: "param_ref", nullable: true, widthPx: 130 },
          { key: "boost_gain", label: "Boost Gain", path: "boost_gain", type: "number", widthPx: 85, step: 0.1 },
          { key: "relief_threshold", label: "Relief Thr", path: "relief_threshold", type: "number", widthPx: 90, step: 0.5 },
          { key: "flow_param", label: "Flow Param Out", path: "flow_param", type: "param_ref", nullable: true, widthPx: 130 },
        ];
      }
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 125, readonly: true },
        { key: "label", label: "Label", path: "label", type: "text", widthPx: 155, nullable: true },
        { key: "is_boundary", label: "Boundary", path: "is_boundary", type: "boolean", widthPx: 75 },
        { key: "capacity", label: "Capacity", path: "capacity", type: "number", widthPx: 85, min: 0.01, step: 1 },
        { key: "initial_inventory", label: "Init Inv", path: "initial_inventory", type: "number", widthPx: 85, min: 0, step: 1 },
        { key: "potential_min", label: "P Min", path: "potential_min", type: "number", widthPx: 75 },
        { key: "potential_max", label: "P Max", path: "potential_max", type: "number", widthPx: 75 },
        { key: "gamma", label: "Gamma", path: "gamma", type: "number", widthPx: 75, min: 0.1, step: 0.1 },
        { key: "source_rate", label: "Src Rate", path: "source_rate", type: "number", widthPx: 85, step: 0.2 },
        { key: "source_param", label: "Src Param", path: "source_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "source_gain", label: "Src Gain", path: "source_gain", type: "number", widthPx: 80, step: 0.1 },
        { key: "inventory_param", label: "Inv -> Param", path: "inventory_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "potential_param", label: "Pot -> Param", path: "potential_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "level_param", label: "Lvl -> Param", path: "level_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "scalars", label: "Init Scalars", path: "scalars", type: "kv_num", widthPx: 170 },
        { key: "scalar_params", label: "Scalar -> Param", path: "scalar_params", type: "kv_str", widthPx: 170 },
      ];
    case "joints":
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 115, readonly: true },
        { key: "kind", label: "Kind", path: "kind", type: "enum", widthPx: 125, options: ["revolute", "prismatic", "gear_couple", "explode_group", "crank_slider", "ik_2bone"].map((k) => ({ value: k, label: k })) },
        { key: "target_node_id", label: "Target Node", path: "target_node_id", type: "node_ref", nullable: true, widthPx: 130 },
        { key: "axis", label: "Axis [x,y,z]", path: "axis", type: "vec3", widthPx: 165, nullable: true },
        { key: "angle_param", label: "Angle Param", path: "angle_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "travel_param", label: "Travel Param", path: "travel_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "multiplier", label: "Mult", path: "multiplier", type: "number", widthPx: 75, step: 0.1 },
        { key: "driver_node_id", label: "Driver Node", path: "driver_node_id", type: "node_ref", nullable: true, widthPx: 125 },
        { key: "driven_node_id", label: "Driven Node", path: "driven_node_id", type: "node_ref", nullable: true, widthPx: 125 },
        { key: "ratio", label: "Ratio", path: "ratio", type: "number", widthPx: 75, step: 0.1 },
        { key: "crank_radius", label: "Crank R", path: "crank_radius", type: "number", widthPx: 80, step: 0.05 },
        { key: "rod_length", label: "Rod Len", path: "rod_length", type: "number", widthPx: 80, step: 0.05 },
        { key: "upper_node_id", label: "Upper Node", path: "upper_node_id", type: "node_ref", nullable: true, widthPx: 125 },
        { key: "lower_node_id", label: "Lower Node", path: "lower_node_id", type: "node_ref", nullable: true, widthPx: 125 },
        { key: "upper_length", label: "L1", path: "upper_length", type: "number", widthPx: 70, step: 0.1 },
        { key: "lower_length", label: "L2", path: "lower_length", type: "number", widthPx: 70, step: 0.1 },
        { key: "target_x_param", label: "IK X Param", path: "target_x_param", type: "param_ref", nullable: true, widthPx: 120 },
        { key: "target_y_param", label: "IK Y Param", path: "target_y_param", type: "param_ref", nullable: true, widthPx: 120 },
        { key: "origin", label: "Origin [x,y,z]", path: "origin", type: "vec3", widthPx: 170, nullable: true },
        { key: "target_tags", label: "Target Tags", path: "target_tags", type: "tag_chips", widthPx: 160 },
      ];
    case "scenarios":
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 115, readonly: true },
        { key: "icon", label: "Icon", path: "icon", type: "text", widthPx: 60, nullable: true },
        { key: "label", label: "Label", path: "label", type: "text", widthPx: 160 },
        { key: "description", label: "Description", path: "description", type: "text", widthPx: 230, nullable: true },
        { key: "param_overrides", label: "Param Overrides", path: "param_overrides", type: "kv_num", widthPx: 220 },
        { key: "cutaway_enabled", label: "Cut On", path: "cutaway_enabled", type: "boolean", widthPx: 75 },
        { key: "sun_azimuth_deg", label: "Sun Az°", path: "sun_azimuth_deg", type: "number", widthPx: 80 },
        { key: "sun_elevation_deg", label: "Sun El°", path: "sun_elevation_deg", type: "number", widthPx: 80 },
      ];
    case "timeline":
      return [
        { key: "track_id", label: "Track ID", path: "track_id", type: "text", widthPx: 130, readonly: true },
        { key: "target", label: "Target", path: "target", type: "text", widthPx: 195 },
        { key: "value_type", label: "Type", path: "value_type", type: "readonly", widthPx: 75, readonly: true },
        { key: "t", label: "Time (s)", path: "t", type: "number", widthPx: 85, min: 0, step: 0.05 },
        { key: "v", label: "Value (Scalar or [x,y,z])", path: "v", type: "dynamic_scalar_or_vec3", widthPx: 200 },
        { key: "ease", label: "Ease", path: "ease", type: "enum", widthPx: 140, options: EASE_VALUES.map((e) => ({ value: e, label: e })) },
      ];
    case "materials":
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 135, readonly: true },
        { key: "preset", label: "Preset", path: "preset", type: "enum", widthPx: 115, options: MATERIAL_PRESETS.map((p) => ({ value: p, label: p })) },
        { key: "color", label: "Color", path: "color", type: "color", widthPx: 95 },
        { key: "emissive", label: "Emissive", path: "emissive", type: "color", widthPx: 95 },
        { key: "metalness", label: "Metal", path: "metalness", type: "number", widthPx: 75, min: 0, max: 1, step: 0.05 },
        { key: "roughness", label: "Rough", path: "roughness", type: "number", widthPx: 75, min: 0, max: 1, step: 0.05 },
        { key: "opacity", label: "Opacity", path: "opacity", type: "number", widthPx: 75, min: 0.02, max: 1, step: 0.05 },
        { key: "hatch_pattern", label: "Hatch", path: "hatch_pattern", type: "enum", nullable: true, widthPx: 120, options: ["none", "diagonal", "crosshatch", "concrete_stipple", "wood_grain"].map((h) => ({ value: h, label: h })) },
        { key: "edge_outline", label: "Edge", path: "edge_outline", type: "boolean", widthPx: 60 },
        { key: "flow_stripe", label: "Flow", path: "flow_stripe", type: "boolean", widthPx: 60 },
        { key: "flow_speed", label: "Flow Spd", path: "flow_speed", type: "number", widthPx: 85, step: 0.1 },
        { key: "flow_color", label: "Flow Col", path: "flow_color", type: "color", widthPx: 95 },
        { key: "wave_amp", label: "Wave Amp", path: "wave_amp", type: "number", widthPx: 85, step: 0.01 },
        { key: "wave_speed", label: "Wave Spd", path: "wave_speed", type: "number", widthPx: 85, step: 0.1 },
      ];
    case "fx":
      if (subTab === "colliders") {
        return [
          { key: "id", label: "ID", path: "id", type: "text", widthPx: 125, readonly: true },
          { key: "kind", label: "Kind", path: "kind", type: "enum", widthPx: 135, options: ["box_bounce", "baffle_deflect", "cylinder_contain", "kill_outside", "floor_plane"].map((k) => ({ value: k, label: k })) },
          { key: "center", label: "Center [x,y,z]", path: "center", type: "vec3", widthPx: 185 },
          { key: "half_extents", label: "Half Ext [x,y,z]", path: "half_extents", type: "vec3", widthPx: 185 },
          { key: "restitution", label: "Bounce", path: "restitution", type: "number", widthPx: 80, min: 0, max: 1.5, step: 0.05 },
          { key: "y_floor", label: "Y Floor", path: "y_floor", type: "number", widthPx: 80, step: 0.1 },
        ];
      }
      if (subTab === "audio_cues") {
        return [
          { key: "id", label: "ID", path: "id", type: "text", widthPx: 130, readonly: true },
          { key: "kind", label: "Kind", path: "kind", type: "enum", widthPx: 125, options: ["noise_rumble", "noise_hiss", "tone_alarm"].map((k) => ({ value: k, label: k })) },
          { key: "param_id", label: "Param", path: "param_id", type: "param_ref", widthPx: 135 },
          { key: "min_val", label: "Min Val", path: "min_val", type: "number", widthPx: 85 },
          { key: "max_val", label: "Max Val", path: "max_val", type: "number", widthPx: 85 },
          { key: "gain", label: "Gain", path: "gain", type: "number", widthPx: 75, min: 0, max: 1, step: 0.02 },
          { key: "freq_hz", label: "Freq Hz", path: "freq_hz", type: "number", widthPx: 85, step: 10 },
        ];
      }
      if (subTab === "storyboard") {
        return [
          { key: "id", label: "ID", path: "id", type: "text", widthPx: 120, readonly: true },
          { key: "title", label: "Title", path: "title", type: "text", widthPx: 170 },
          { key: "caption", label: "Caption", path: "caption", type: "text", widthPx: 210, nullable: true },
          { key: "start_s", label: "Start (s)", path: "start_s", type: "number", widthPx: 80, min: 0, step: 0.2 },
          { key: "end_s", label: "End (s)", path: "end_s", type: "number", widthPx: 80, min: 0.1, step: 0.2 },
          { key: "camera_position", label: "Cam Pos [x,y,z]", path: "camera_position", type: "vec3", widthPx: 185 },
          { key: "camera_target", label: "Cam Target [x,y,z]", path: "camera_target", type: "vec3", widthPx: 185 },
          { key: "fov_deg", label: "FOV°", path: "fov_deg", type: "number", widthPx: 70 },
          { key: "explode_factor", label: "Explode", path: "explode_factor", type: "number", widthPx: 75, min: 0, max: 1, step: 0.05 },
          { key: "ease", label: "Ease", path: "ease", type: "enum", widthPx: 135, options: EASE_VALUES.map((e) => ({ value: e, label: e })) },
        ];
      }
      return [
        { key: "id", label: "ID", path: "id", type: "text", widthPx: 125, readonly: true },
        { key: "origin", label: "Origin [x,y,z]", path: "origin", type: "vec3", widthPx: 180 },
        { key: "direction", label: "Dir [x,y,z]", path: "direction", type: "vec3", widthPx: 180 },
        { key: "rate_per_s", label: "Rate/s", path: "rate_per_s", type: "number", widthPx: 75 },
        { key: "rate_param", label: "Rate Param", path: "rate_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "speed_min", label: "Spd Min", path: "speed_min", type: "number", widthPx: 75 },
        { key: "speed_max", label: "Spd Max", path: "speed_max", type: "number", widthPx: 75 },
        { key: "speed_param", label: "Spd Param", path: "speed_param", type: "param_ref", nullable: true, widthPx: 125 },
        { key: "life_s", label: "Life (s)", path: "life_s", type: "number", widthPx: 75, step: 0.1 },
        { key: "size", label: "Size", path: "size", type: "number", widthPx: 75, step: 0.01 },
        { key: "style", label: "Style", path: "style", type: "enum", nullable: true, widthPx: 95, options: ["sphere", "droplet", "wisp", "bubble"].map((s) => ({ value: s, label: s })) },
        { key: "glow", label: "Glow", path: "glow", type: "number", widthPx: 75, step: 0.1 },
        { key: "color", label: "Color", path: "color", type: "color", widthPx: 95 },
        { key: "gravity", label: "Gravity [x,y,z]", path: "gravity", type: "vec3", widthPx: 175 },
      ];
    case "macro": {
      const asm = scene.macro_assembly as Partial<MacroAssemblyV1> | undefined;
      if (subTab === "socket_routes") {
        return [
          { key: "line_no", label: "Line No", path: "line_no", type: "text", widthPx: 135, readonly: true },
          { key: "route_kind", label: "Strategy", path: "route_kind", type: "enum", widthPx: 130, options: ["pipe", "insulated_pipe", "duct_rect", "structural_member", "wire", "water_channel"].map((k) => ({ value: k, label: k })) },
          { key: "from_socket", label: "From Socket", path: "from_socket", type: "text", widthPx: 155 },
          { key: "to_socket", label: "To Socket", path: "to_socket", type: "text", widthPx: 155 },
          { key: "od_mm", label: "OD (mm)", path: "od_mm", type: "number", widthPx: 85, step: 5 },
          { key: "width_mm", label: "W (mm)", path: "width_mm", type: "number", widthPx: 85, step: 10 },
          { key: "height_mm", label: "H (mm)", path: "height_mm", type: "number", widthPx: 85, step: 10 },
          { key: "bend_radius_mm", label: "Bend R (mm)", path: "bend_radius_mm", type: "number", widthPx: 95, step: 10 },
          { key: "flow_param", label: "Flow Param", path: "flow_param", type: "param_ref", nullable: true, widthPx: 130 },
          { key: "flow_color", label: "Flow Col", path: "flow_color", type: "color", widthPx: 95 },
        ];
      }
      if (subTab === "operations") {
        return [
          { key: "idx", label: "#", path: "_idx", type: "readonly", widthPx: 45, readonly: true },
          { key: "op", label: "Operation", path: "op", type: "readonly", widthPx: 165, readonly: true },
          { key: "summary", label: "Target / Payload Summary", path: "_summary", type: "readonly", widthPx: 520, readonly: true },
        ];
      }
      const cols: TableColumnDef[] = [
        { key: "id", label: "Instance ID", path: "id", type: "text", widthPx: 120, readonly: true },
        { key: "name", label: "Name", path: "name", type: "text", widthPx: 170, nullable: true },
        { key: "macro_id", label: "Macro ID", path: "macro_id", type: "readonly", widthPx: 165, readonly: true },
        { key: "pos_mm", label: "Pos (mm) [x,y,z]", path: "pos_mm", type: "vec3", widthPx: 195 },
        { key: "rot_deg", label: "Rot (deg) [x,y,z]", path: "rot_deg", type: "vec3", widthPx: 185 },
      ];
      const defMap = new Map(geomMacros.map((m) => [m.macro_id, m]));
      for (const m of asm?.geom_macros ?? []) defMap.set(m.macro_id, m);
      const seenIn = new Set<string>();
      for (const inst of asm?.instances ?? []) {
        const def = defMap.get(inst.macro_id);
        for (const [k, spec] of Object.entries(def?.inputs_schema ?? {})) {
          if (seenIn.has(k)) continue;
          seenIn.add(k);
          cols.push({
            key: `in_${k}`,
            label: `$in.${k}${spec.unit ? ` (${spec.unit})` : ""}`,
            path: `inputs.${k}`,
            type: spec.type === "boolean" ? "boolean" : spec.type === "integer" ? "integer" : spec.type === "string" ? "text" : "number",
            min: spec.min,
            max: spec.max,
            step: spec.step,
            widthPx: 115,
          });
        }
      }
      return cols;
    }
    case "scene":
      return [];
  }
}

export function getRowsForEntity(tab: TableEntityTabId, scene: SceneIr, subTab: TableSubTabId = "default", nodeKindFilter = "all"): TableRowItem[] {
  switch (tab) {
    case "nodes":
      return scene.nodes
        .filter((n) => nodeKindFilter === "all" || n.kind === nodeKindFilter)
        .map((n) => ({ rowKey: `node:${n.id}`, id: n.id, raw: n as unknown as Record<string, unknown> }));
    case "annotations":
      return scene.annotations.map((a) => ({ rowKey: `ann:${a.id}`, id: a.id, raw: a as unknown as Record<string, unknown> }));
    case "params":
      return scene.params.map((p) => ({ rowKey: `param:${p.id}`, id: p.id, raw: p as unknown as Record<string, unknown> }));
    case "rules":
      return scene.rules.map((r) => ({ rowKey: `rule:${r.id}`, id: r.id, raw: r as unknown as Record<string, unknown> }));
    case "network":
      if (subTab === "links") {
        return (scene.sim_network?.links ?? []).map((l) => ({ rowKey: `link:${l.id}`, id: l.id, raw: l as unknown as Record<string, unknown> }));
      }
      return (scene.sim_network?.compartments ?? []).map((c) => ({ rowKey: `comp:${c.id}`, id: c.id, raw: c as unknown as Record<string, unknown> }));
    case "joints":
      return (scene.joints ?? []).map((j) => ({ rowKey: `joint:${j.id}`, id: j.id, raw: j as unknown as Record<string, unknown> }));
    case "scenarios":
      return (scene.scenarios ?? []).map((s) => ({ rowKey: `scen:${s.id}`, id: s.id, raw: s as unknown as Record<string, unknown> }));
    case "timeline": {
      const flat: TableRowItem[] = [];
      for (const tr of scene.timeline.tracks) {
        tr.keyframes.forEach((kf, ki) => {
          flat.push({
            rowKey: `kf:${tr.id}:${kf.t}:${ki}`,
            id: `${tr.id}@${kf.t}`,
            raw: { track_id: tr.id, target: tr.target, value_type: tr.value_type, t: kf.t, v: kf.v, ease: kf.ease, _orig_t: kf.t },
          });
        });
      }
      return flat;
    }
    case "materials":
      return scene.materials.map((m) => ({ rowKey: `mat:${m.id}`, id: m.id, raw: m as unknown as Record<string, unknown> }));
    case "fx":
      if (subTab === "colliders") return scene.colliders.map((c) => ({ rowKey: `col:${c.id}`, id: c.id, raw: c as unknown as Record<string, unknown> }));
      if (subTab === "audio_cues") return scene.audio_cues.map((a) => ({ rowKey: `aud:${a.id}`, id: a.id, raw: a as unknown as Record<string, unknown> }));
      if (subTab === "storyboard") return (scene.storyboard ?? []).map((s) => ({ rowKey: `sb:${s.id}`, id: s.id, raw: s as unknown as Record<string, unknown> }));
      return scene.emitters.map((e) => ({ rowKey: `em:${e.id}`, id: e.id, raw: e as unknown as Record<string, unknown> }));
    case "macro": {
      const asm = scene.macro_assembly as Partial<MacroAssemblyV1> | undefined;
      if (!asm) return [];
      if (subTab === "socket_routes") {
        return (asm.socket_routes ?? []).map((r) => ({ rowKey: `rt:${r.line_no}`, id: r.line_no, raw: r as unknown as Record<string, unknown> }));
      }
      if (subTab === "operations") {
        return (asm.operations ?? []).map((o, idx) => ({
          rowKey: `op:${idx}`,
          id: String(idx),
          raw: { _idx: idx, op: o.op, _summary: JSON.stringify(o) },
        }));
      }
      return (asm.instances ?? []).map((inst) => ({ rowKey: `inst:${inst.id}`, id: inst.id, raw: inst as unknown as Record<string, unknown> }));
    }
    case "scene":
      return [];
  }
}

export function getSingletonSceneRows(scene: SceneIr): SingletonRowItem[] {
  return [
    { id: "scene.title", label: "Scene Title", path: "title", type: "text", value: scene.title, group: "Metadata" },
    { id: "scene.description", label: "Description", path: "description", type: "text", value: scene.description ?? "", group: "Metadata" },
    { id: "scene.scope_notice", label: "Scope Notice", path: "scope_notice", type: "text", value: scene.scope_notice, group: "Metadata" },
    { id: "solver.fixed_dt_s", label: "Fixed dt (s)", path: "solver.fixed_dt_s", type: "number", value: scene.solver.fixed_dt_s, min: 0.001, max: 0.05, step: 0.002, group: "Solver" },
    { id: "solver.max_substeps", label: "Max Substeps", path: "solver.max_substeps", type: "integer", value: scene.solver.max_substeps, min: 1, max: 32, step: 1, group: "Solver" },
    { id: "solver.particle_capacity", label: "Particle Capacity", path: "solver.particle_capacity", type: "integer", value: scene.solver.particle_capacity, min: 0, max: 20000, step: 50, group: "Solver" },
    { id: "solver.duration_s", label: "Duration (s)", path: "solver.duration_s", type: "number", value: scene.solver.duration_s, min: 0.2, max: 600, step: 0.5, group: "Solver" },
    { id: "solver.loop", label: "Loop Timeline", path: "solver.loop", type: "boolean", value: scene.solver.loop, group: "Solver" },
    { id: "cutaway.enabled", label: "Cutaway Enabled", path: "cutaway.enabled", type: "boolean", value: scene.cutaway.enabled, group: "Section Cutaway" },
    { id: "cutaway.mode", label: "Cutaway Mode", path: "cutaway.mode", type: "enum", value: scene.cutaway.mode ?? "plane", options: [{ value: "plane", label: "plane" }, { value: "box", label: "box" }], group: "Section Cutaway" },
    { id: "cutaway.axis", label: "Plane Axis", path: "cutaway.axis", type: "enum", value: scene.cutaway.axis, options: ["x", "y", "z"].map((v) => ({ value: v, label: v })), group: "Section Cutaway" },
    { id: "cutaway.offset", label: "Plane Offset", path: "cutaway.offset", type: "number", value: scene.cutaway.offset, step: 0.05, group: "Section Cutaway" },
    { id: "cutaway.invert", label: "Invert Plane", path: "cutaway.invert", type: "boolean", value: scene.cutaway.invert, group: "Section Cutaway" },
    { id: "cutaway.box_min", label: "Box Min [x,y,z]", path: "cutaway.box_min", type: "vec3", value: scene.cutaway.box_min ?? [-5, -2, -5], group: "Section Cutaway" },
    { id: "cutaway.box_max", label: "Box Max [x,y,z]", path: "cutaway.box_max", type: "vec3", value: scene.cutaway.box_max ?? [5, 8, 2.5], group: "Section Cutaway" },
    { id: "cutaway.affect_mask", label: "Affect Layer Mask", path: "cutaway.affect_mask", type: "clip_mask", value: scene.cutaway.affect_mask ?? 0xffff, group: "Section Cutaway" },
    { id: "cutaway.cap_fill", label: "Stencil Cap Fill", path: "cutaway.cap_fill", type: "boolean", value: scene.cutaway.cap_fill ?? true, group: "Section Cutaway" },
    { id: "cutaway.cap_color", label: "Cap Color", path: "cutaway.cap_color", type: "color", value: scene.cutaway.cap_color ?? "#f97316", group: "Section Cutaway" },
    { id: "cutaway.cap_hatch", label: "Cap Hatch", path: "cutaway.cap_hatch", type: "boolean", value: scene.cutaway.cap_hatch ?? true, group: "Section Cutaway" },
    { id: "lighting.preset", label: "Lighting Preset", path: "lighting.preset", type: "enum", value: scene.lighting?.preset ?? "studio", options: ["studio", "daylight", "blueprint"].map((v) => ({ value: v, label: v })), group: "Look-Dev & Lighting" },
    { id: "lighting.sun_azimuth_deg", label: "Sun Azimuth (°)", path: "lighting.sun_azimuth_deg", type: "number", value: scene.lighting?.sun_azimuth_deg ?? 42, min: 0, max: 360, step: 2, group: "Look-Dev & Lighting" },
    { id: "lighting.sun_elevation_deg", label: "Sun Elevation (°)", path: "lighting.sun_elevation_deg", type: "number", value: scene.lighting?.sun_elevation_deg ?? 52, min: 2, max: 89, step: 2, group: "Look-Dev & Lighting" },
    { id: "lighting.clay_mode", label: "Clay Override", path: "lighting.clay_mode", type: "boolean", value: Boolean(scene.lighting?.clay_mode), group: "Look-Dev & Lighting" },
    { id: "lighting.crease_edges", label: "Crease Outlines", path: "lighting.crease_edges", type: "boolean", value: Boolean(scene.lighting?.crease_edges), group: "Look-Dev & Lighting" },
    { id: "lighting.shadows", label: "Cast Shadows", path: "lighting.shadows", type: "boolean", value: scene.lighting?.shadows !== false, group: "Look-Dev & Lighting" },
    { id: "lighting.background", label: "Backdrop Color", path: "lighting.background", type: "color", value: scene.lighting?.background ?? "#0b1220", group: "Look-Dev & Lighting" },
    { id: "lighting.env_intensity", label: "Env Reflection", path: "lighting.env_intensity", type: "number", value: scene.lighting?.env_intensity ?? 0.45, min: 0, max: 2, step: 0.05, group: "Look-Dev & Lighting" },
    { id: "camera.position", label: "Camera Position", path: "camera.position", type: "vec3", value: scene.camera.position, group: "Default Camera" },
    { id: "camera.target", label: "Camera Target", path: "camera.target", type: "vec3", value: scene.camera.target, group: "Default Camera" },
    { id: "camera.fov_deg", label: "Camera FOV (°)", path: "camera.fov_deg", type: "number", value: scene.camera.fov_deg, min: 5, max: 120, step: 1, group: "Default Camera" },
    { id: "camera.path_mode", label: "Flight Path Mode", path: "camera.path_mode", type: "enum", value: scene.camera.path_mode ?? "keyframe_linear", options: [{ value: "keyframe_linear", label: "keyframe_linear" }, { value: "catmull_rom_spline", label: "catmull_rom_spline" }], group: "Default Camera" },
  ];
}

export function buildOperationForCellEdit(
  tab: TableEntityTabId,
  subTab: TableSubTabId,
  row: TableRowItem,
  col: TableColumnDef,
  newValue: unknown
): MacroPatchOperation | null {
  if (tab === "nodes") {
    if (col.path === "id") {
      return typeof newValue === "string" && newValue.trim() ? { op: "rename_node", id: row.id, new_id: newValue.trim() } : null;
    }
    if (col.path.startsWith("geom.")) {
      return { op: "patch_node", id: row.id, geom_patch: { [col.path.slice(5)]: newValue } };
    }
    if (col.path.startsWith("bindings.")) {
      return { op: "patch_node", id: row.id, bindings_patch: { [col.path.slice(9)]: newValue } };
    }
    const updated = setAtPathImmutable(row.raw as unknown as NodeSpec, col.path, newValue);
    if (col.path.startsWith("reveal.")) {
      if (!updated.reveal?.axis) updated.reveal = { axis: "y", progress: typeof newValue === "number" ? newValue : 1 };
      return { op: "patch_node", id: row.id, patch: { reveal: updated.reveal } };
    }
    const topKey = col.path.split(".")[0] as keyof NodeSpec;
    return { op: "patch_node", id: row.id, patch: { [topKey]: updated[topKey] } };
  }

  if (tab === "annotations") {
    const updated = setAtPathImmutable(row.raw as unknown as AnnotationSpec, col.path, newValue);
    return { op: "upsert_annotation", annotation: updated };
  }
  if (tab === "params") {
    const updated = setAtPathImmutable(row.raw as unknown as ParamSpec, col.path, newValue);
    return { op: "upsert_param", param: updated };
  }
  if (tab === "rules") {
    const updated = setAtPathImmutable(row.raw as unknown as RuleSpec, col.path, newValue);
    return { op: "upsert_rule", rule: updated };
  }
  if (tab === "network") {
    if (subTab === "links") {
      const updated = setAtPathImmutable(row.raw as unknown as SimFlowLinkSpec, col.path, newValue);
      return { op: "upsert_flow_link", link: updated };
    }
    const updated = setAtPathImmutable(row.raw as unknown as SimCompartmentSpec, col.path, newValue);
    return { op: "upsert_compartment", compartment: updated };
  }
  if (tab === "joints") {
    const updated = setAtPathImmutable(row.raw as unknown as KinematicJointSpec, col.path, newValue);
    return { op: "upsert_joint", joint: updated };
  }
  if (tab === "scenarios") {
    const updated = setAtPathImmutable(row.raw as unknown as SimScenarioSpec, col.path, newValue);
    return { op: "upsert_scenario", scenario: updated };
  }
  if (tab === "materials") {
    const updated = setAtPathImmutable(row.raw as unknown as MaterialSpec, col.path, newValue);
    return { op: "upsert_material", material: updated };
  }
  if (tab === "fx") {
    if (subTab === "colliders") return { op: "upsert_collider", collider: setAtPathImmutable(row.raw as unknown as ColliderSpec, col.path, newValue) };
    if (subTab === "audio_cues") return { op: "upsert_audio_cue", audio_cue: setAtPathImmutable(row.raw as unknown as AudioCueSpec, col.path, newValue) };
    if (subTab === "storyboard") return { op: "upsert_storyboard_shot", shot: setAtPathImmutable(row.raw as unknown as StoryboardShotSpec, col.path, newValue) };
    return { op: "upsert_emitter", emitter: setAtPathImmutable(row.raw as unknown as EmitterSpec, col.path, newValue) };
  }
  if (tab === "timeline") {
    const target = String(row.raw.target ?? "");
    const vt = row.raw.value_type as "scalar" | "vec3";
    const origT = Number(row.raw._orig_t ?? row.raw.t ?? 0);
    if (col.path === "target" && typeof newValue === "string" && newValue.trim()) {
      return {
        op: "upsert_keyframe",
        old_target: target,
        replace_t: origT,
        target: newValue.trim(),
        value_type: vt,
        t: origT,
        v: row.raw.v as number | Vec3,
        ease: row.raw.ease as EaseKind,
      };
    }
    const nextT = col.path === "t" ? Number(newValue) : origT;
    const nextV = col.path === "v" ? (newValue as number | Vec3) : (row.raw.v as number | Vec3);
    const nextEase = col.path === "ease" ? (newValue as EaseKind) : (row.raw.ease as EaseKind);
    return { op: "upsert_keyframe", target, replace_t: col.path === "t" ? origT : undefined, value_type: vt, t: nextT, v: nextV, ease: nextEase };
  }
  if (tab === "macro") {
    if (subTab === "socket_routes") {
      const updated = setAtPathImmutable(row.raw, col.path, newValue);
      return { op: "upsert_socket_route", route: updated };
    }
    if (col.path.startsWith("inputs.")) {
      return { op: "patch_macro_instance", kind: "geom", id: row.id, inputs: { [col.path.slice(7)]: newValue as number | boolean | string } };
    }
    if (col.path === "name") return { op: "patch_macro_instance", kind: "geom", id: row.id, name: String(newValue ?? "") };
    if (col.path === "pos_mm") return { op: "patch_macro_instance", kind: "geom", id: row.id, pos_mm: newValue as Vec3 };
    if (col.path === "rot_deg") return { op: "patch_macro_instance", kind: "geom", id: row.id, rot_deg: newValue as Vec3 };
  }
  return null;
}

export function buildSingletonEditOperation(path: string, val: unknown): MacroPatchOperation {
  const [root, field] = path.split(".");
  if (root === "solver") return { op: "set_solver", patch: { [field]: val } };
  if (root === "camera") return { op: "set_camera", patch: { [field]: val } };
  if (root === "cutaway") return { op: "set_cutaway", patch: { [field]: val } };
  if (root === "lighting") return { op: "set_lighting", patch: { [field]: val } };
  return { op: "set_scene_meta", [root]: val } as MacroPatchOperation;
}

export function buildAddRowOperation(tab: TableEntityTabId, subTab: TableSubTabId, scene: SceneIr): MacroPatchOperation | null {
  const uniq = (pre: string, ids: string[]) => {
    const s = new Set(ids);
    let k = 1;
    while (s.has(`${pre}_${k}`)) k++;
    return `${pre}_${k}`;
  };
  switch (tab) {
    case "nodes": {
      const id = uniq("part", scene.nodes.map((n) => n.id));
      return {
        op: "upsert_node",
        node: {
          id,
          parent_id: null,
          name: id,
          kind: "box",
          material_id: scene.materials[0]?.id,
          position: [0, 0.5, 0],
          rotation_deg: [0, 0, 0],
          scale: [1, 1, 1],
          visible: true,
          geom: { width: 1, height: 1, depth: 1 },
        },
      };
    }
    case "annotations": {
      const id = uniq("tag", scene.annotations.map((a) => a.id));
      return { op: "upsert_annotation", annotation: { id, kind: "label", text: "NEW TAG", anchor: [0, 1, 0], offset_px: [0, -28] } };
    }
    case "params": {
      const id = uniq("param", scene.params.map((p) => p.id));
      return { op: "upsert_param", param: { id, label: id, unit: "u", value: 0.5, min: 0, max: 1, step: 0.05, provenance: "user_authored", control: "slider" } };
    }
    case "rules": {
      const p0 = scene.params[0]?.id ?? "", p1 = scene.params[1]?.id ?? p0;
      if (!p1) return null;
      const id = uniq("rule", scene.rules.map((r) => r.id));
      return { op: "upsert_rule", rule: { id, kind: "linear_map", input_param: p0, output_param: p1, in_min: 0, in_max: 1, out_min: 0, out_max: 1 } };
    }
    case "network": {
      const net = scene.sim_network ?? { compartments: [], links: [] };
      if (subTab === "links") {
        if (net.compartments.length < 2) return null;
        const id = uniq("L", net.links.map((l) => l.id));
        return { op: "upsert_flow_link", link: { id, label: id, from_compartment: net.compartments[0].id, to_compartment: net.compartments[1].id, conductance: 2.5, exponent: 0.5, one_way: true } };
      }
      const id = uniq("comp", net.compartments.map((c) => c.id));
      return { op: "upsert_compartment", compartment: { id, label: id, capacity: 100, initial_inventory: 50, potential_min: 0, potential_max: 10 } };
    }
    case "joints": {
      const n0 = scene.nodes[0]?.id ?? "", p0 = scene.params[0]?.id ?? "";
      if (!n0) return null;
      const id = uniq("joint", (scene.joints ?? []).map((j) => j.id));
      return { op: "upsert_joint", joint: { id, kind: "revolute", target_node_id: n0, axis: [0, 1, 0], angle_param: p0, multiplier: 1 } };
    }
    case "scenarios": {
      const id = uniq("scen", (scene.scenarios ?? []).map((s) => s.id));
      const p0 = scene.params[0];
      return { op: "upsert_scenario", scenario: { id, label: `Scenario ${id}`, icon: "⚡", param_overrides: p0 ? { [p0.id]: p0.max } : {} } };
    }
    case "timeline": {
      const target = scene.nodes[0] ? `node.${scene.nodes[0].id}.position` : "assembly.explode";
      const vt = target === "assembly.explode" ? "scalar" : "vec3";
      const val = target === "assembly.explode" ? 0 : [...(scene.nodes[0]?.position ?? [0, 0, 0])] as Vec3;
      const ex = scene.timeline.tracks.find((x) => x.target === target);
      const t = ex ? Math.round(((ex.keyframes[ex.keyframes.length - 1]?.t ?? 0) + 1) * 1000) / 1000 : 0;
      return { op: "upsert_keyframe", target, value_type: vt, t, v: val, ease: "ease_in_out_cubic" };
    }
    case "materials": {
      const id = uniq("mat", scene.materials.map((m) => m.id));
      return { op: "upsert_material", material: { id, preset: "steel", color: "#64748b", metalness: 0.6, roughness: 0.35, opacity: 1 } };
    }
    case "fx":
      if (subTab === "colliders") return { op: "upsert_collider", collider: { id: uniq("col", scene.colliders.map((c) => c.id)), kind: "kill_outside", center: [0, 0, 0], half_extents: [10, 8, 6], restitution: 0.2 } };
      if (subTab === "audio_cues") return { op: "upsert_audio_cue", audio_cue: { id: uniq("aud", scene.audio_cues.map((a) => a.id)), kind: "noise_rumble", param_id: scene.params[0]?.id ?? "", min_val: 0, max_val: 1, gain: 0.14 } };
      if (subTab === "storyboard") {
        const id = uniq("shot", (scene.storyboard ?? []).map((s) => s.id));
        return { op: "upsert_storyboard_shot", shot: { id, title: id, start_s: 0, end_s: 3, camera_position: [...scene.camera.position], camera_target: [...scene.camera.target], fov_deg: scene.camera.fov_deg, ease: "ease_in_out_cubic" } };
      }
      return { op: "upsert_emitter", emitter: { id: uniq("em", scene.emitters.map((e) => e.id)), origin: [0, 0.5, 0], direction: [1, 0, 0], spread_deg: 16, speed_min: 1.4, speed_max: 2.2, rate_per_s: 30, life_s: 1.6, size: 0.08, phase_id: 0, color: "#38bdf8", gravity: [0, -0.8, 0], drag: 0.15 } };
    case "scene":
    case "macro":
      return null;
  }
}

export function buildDeleteRowOperation(tab: TableEntityTabId, subTab: TableSubTabId, row: TableRowItem): MacroPatchOperation | null {
  switch (tab) {
    case "nodes": return { op: "delete_node", id: row.id };
    case "annotations": return { op: "delete_annotation", id: row.id };
    case "params": return { op: "delete_param", id: row.id };
    case "rules": return { op: "delete_rule", id: row.id };
    case "network": return { op: subTab === "links" ? "delete_flow_link" : "delete_compartment", id: row.id };
    case "joints": return { op: "delete_joint", id: row.id };
    case "scenarios": return { op: "delete_scenario", id: row.id };
    case "timeline": return { op: "delete_keyframe", target: String(row.raw.target ?? ""), t: Number(row.raw._orig_t ?? row.raw.t ?? 0) };
    case "materials": return { op: "delete_material", id: row.id };
    case "fx":
      if (subTab === "colliders") return { op: "delete_collider", id: row.id };
      if (subTab === "audio_cues") return { op: "delete_audio_cue", id: row.id };
      if (subTab === "storyboard") return { op: "delete_storyboard_shot", id: row.id };
      return { op: "delete_emitter", id: row.id };
    case "macro":
      return subTab === "socket_routes" ? { op: "delete_socket_route", line_no: row.id } : null;
    case "scene":
      return null;
  }
}
