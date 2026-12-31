export type Vec3 = [number, number, number];
export type EaseKind = "linear" | "step" | "smoothstep" | "ease_in_cubic" | "ease_out_cubic" | "ease_in_out_cubic" | "spring_damped";
export type ProvenanceLevel = "USER_AUTHORED" | "DEMO_ILLUSTRATIVE_ONLY" | "EXTERNAL_REFERENCE";
export type DomainPackId = "process-piping" | "architecture" | "mechanical" | "kids-stem" | (string & {});
export type AudienceShellId = "studio" | "architect" | "kids" | (string & {});
export type NodeKind =
  | "group" | "box" | "cylinder" | "capsule" | "plate" | "torus" | "tube" | "coil"
  | "mesh_grid" | "fluid_volume" | "revolve_profile" | "extrude_profile" | "imported_mesh" | "shared_mesh";
export type LengthUnit = "m" | "mm" | "cm" | "in" | "ft";
export interface SelectedCameraWaypoint { kind: "position" | "target"; index: number; }
export type CameraPathMode = "keyframe_linear" | "catmull_rom_spline";
export type RevealAxis = "x" | "y" | "z" | "-x" | "-y" | "-z";

export interface ImportedAssetSpec {
  id: string; format: "glb" | "dxf" | "step" | "uxml" | "ifc"; source_filename: string; source_sha256: string;
  source_unit: LengthUnit; unit_source: "file_header" | "gltf_spec_meters" | "user_override"; scale_to_scene: number; schema_tag?: string;
  tessellation_status:
    | "EXACT_TRIANGLES" | "OCCT_BREP_TRIANGLES" | "WIREFRAME_AND_FACES"
    | "POINT_CLOUD_METADATA_ONLY_NEEDS_OCCT" | "TOPOLOGY_NATIVE_NODES"
    | "EXTRUDED_FLOORPLAN_NODES" | "IFC_BIM_NATIVE_NODES";
  provenance: "EXTERNAL_REFERENCE" | "USER_AUTHORED" | "AI_BLUEPRINT_ILLUSTRATIVE";
  summary?: Record<string, unknown>; inline_payload_ref?: string;
}

export interface ParamSpec {
  id: string; label: string; unit: string; value: number; min: number; max: number; step?: number;
  provenance: "user_authored" | "demo_illustrative" | "external_reference"; control: "slider" | "toggle" | "readonly";
}

export interface RuleSpec {
  id: string;
  kind: "threshold_hysteresis" | "linear_map" | "clamp" | "sine_wave" | "integrator_balance" | "expr" | "table_1d" | "pid";
  input_param?: string; inlet_param?: string; outlet_param?: string; relief_param?: string; output_param: string;
  set_high?: number; reset_low?: number; open_time_s?: number; close_time_s?: number; state_param?: string;
  in_min?: number; in_max?: number; out_min?: number; out_max?: number; gain?: number; amplitude?: number; frequency_hz?: number; bias?: number;
  expression?: string; points?: [number, number][];
  setpoint?: number; setpoint_param?: string; kp?: number; ki?: number; kd?: number; reverse_acting?: boolean;
}

/** Universal Compartment (Effort-Flow storage node: tank, room, reservoir, magma chamber, battery) */
export interface SimCompartmentSpec {
  id: string;
  label?: string;
  capacity: number;
  initial_inventory: number;
  potential_min?: number;
  potential_max?: number;
  gamma?: number;
  is_boundary?: boolean;
  source_rate?: number;
  source_param?: string;
  source_gain?: number;
  /** Initial carried scalar values (e.g. { temp: 22, smoke: 0 }) */
  scalars?: Record<string, number>;
  /** Constant scalar source/sink rate per second */
  scalar_sources?: Record<string, number>;
  /** Parameter-driven scalar source rate (scalar_name -> param_id) */
  scalar_source_params?: Record<string, string>;
  /** Optional parameter write-backs so 3D bindings, gauges, and trends react automatically */
  inventory_param?: string;
  potential_param?: string;
  level_param?: string;
  scalar_params?: Record<string, string>;
}

/** Universal Flow Link (pipe, duct, valve, damper, door, wire, river channel, spillway) */
export interface SimFlowLinkSpec {
  id: string;
  label?: string;
  kind?: "flow" | "heat_transfer";
  exchange_scalar?: string;
  from_compartment: string;
  to_compartment: string;
  conductance: number;
  exponent?: number;
  opening_param?: string;
  opening_scale?: number;
  boost_param?: string;
  boost_gain?: number;
  elevation_delta?: number;
  gravity_coeff?: number;
  one_way?: boolean;
  relief_threshold?: number;
  delay_s?: number;
  flow_param?: string;
}

export interface SimNetworkSpec {
  compartments: SimCompartmentSpec[];
  links: SimFlowLinkSpec[];
}

/** One-click interactive scenario / upset / "What If?" experiment preset */
export interface SimScenarioSpec {
  id: string;
  label: string;
  icon?: string;
  description?: string;
  color?: string;
  param_overrides?: Record<string, number>;
  cutaway_enabled?: boolean;
  explode_override?: number | null;
  sun_azimuth_deg?: number;
  sun_elevation_deg?: number;
}

export type MaterialPreset =
  | "steel" | "matte" | "glass" | "fluid" | "emissive" | "mesh"
  | "concrete" | "masonry" | "timber" | "plaster" | "clay" | "anodized";

export interface MaterialSpec {
  id: string; preset: MaterialPreset; color: string; emissive?: string; metalness: number; roughness: number; opacity: number;
  wave_amp?: number; wave_speed?: number; flow_stripe?: boolean; flow_speed?: number; flow_color?: string;
  hatch_pattern?: "none" | "diagonal" | "crosshatch" | "concrete_stipple" | "wood_grain"; edge_outline?: boolean;
}

export interface NodeRevealSpec { axis: RevealAxis; progress?: number; }

export interface NodeBindingsSpec {
  fill_param?: string; base_level_param?: string; turbulence_param?: string; compress_param?: string; emissive_param?: string; flow_param?: string;
  spin_param?: string; spin_axis?: "x" | "y" | "z"; spin_deg_per_s?: number;
  visible_when_param?: string; visible_threshold?: number;
  opacity_param?: string; reveal_param?: string; phase_start_s?: number; phase_end_s?: number;
  rotate_param?: string; rotate_axis?: "x" | "y" | "z"; rotate_scale_deg?: number;
  translate_param?: string; translate_axis?: "x" | "y" | "z"; translate_scale?: number;
  compartment_id?: string;
  link_id?: string;
  field_param?: string;
  field_colormap?: string;
  field_min?: number;
  field_max?: number;
  field_strength?: number;
}

export interface NodeSpec {
  id: string; parent_id?: string | null; name: string; kind: NodeKind; material_id?: string; asset_id?: string;
  position: Vec3; rotation_deg: Vec3; scale: Vec3; visible: boolean; clippable?: boolean; explode_vector?: Vec3;
  pivot?: Vec3; tags?: string[]; clip_mask?: number; instance_key?: string; reveal?: NodeRevealSpec;
  geom?: Record<string, unknown>; bindings?: NodeBindingsSpec;
}

export type KinematicJointSpec =
  | { id: string; kind: "revolute"; target_node_id: string; axis: Vec3; angle_param: string; multiplier?: number; offset_deg?: number; }
  | { id: string; kind: "prismatic"; target_node_id: string; axis: Vec3; travel_param: string; multiplier?: number; offset?: number; }
  | { id: string; kind: "gear_couple"; driver_node_id: string; driven_node_id: string; axis: Vec3; ratio: number; }
  | { id: string; kind: "explode_group"; target_tags: string[]; mode: "axial" | "radial" | "vertical_floor_lift"; direction?: Vec3; factor_param?: string; step_spacing?: number; }
  | { id: string; kind: "crank_slider"; crank_node_id?: string; rod_node_id?: string; slider_node_id?: string; angle_param: string; crank_radius: number; rod_length: number; origin?: Vec3; multiplier?: number; offset_deg?: number; }
  | { id: string; kind: "ik_2bone"; upper_node_id: string; lower_node_id: string; effector_node_id?: string; upper_length: number; lower_length: number; origin?: Vec3; target_x_param?: string; target_y_param?: string; target_pos?: Vec3; bend_direction?: 1 | -1; plane?: "xy" | "zy"; };

export interface CutawaySpec {
  enabled: boolean; mode?: "plane" | "box"; axis: "x" | "y" | "z"; offset: number; invert: boolean;
  box_min?: Vec3; box_max?: Vec3; affect_mask?: number; cap_fill?: boolean; cap_color?: string; cap_hatch?: boolean;
}

export interface LightingSpec {
  preset?: "studio" | "daylight" | "blueprint"; sun_azimuth_deg?: number; sun_elevation_deg?: number;
  clay_mode?: boolean; crease_edges?: boolean; shadows?: boolean;
  background?: string; env_intensity?: number;
}

export interface EmitterSpec {
  id: string; origin: Vec3; jitter?: Vec3; direction: Vec3; spread_deg: number; speed_min: number; speed_max: number;
  rate_per_s: number; life_s: number; size: number; phase_id: number; color: string; gravity: Vec3; drag: number;
  rate_param?: string; speed_param?: string;
  style?: "sphere" | "droplet" | "wisp" | "bubble"; glow?: number;
}

export interface ColliderSpec { id: string; kind: "box_bounce" | "baffle_deflect" | "cylinder_contain" | "kill_outside" | "floor_plane"; center: Vec3; half_extents: Vec3; restitution: number; y_floor?: number; }

export interface AnnotationSpec {
  id: string; kind: "label" | "badge" | "gauge" | "pid_link" | "flow_arrow"; text?: string; subtext?: string;
  anchor: Vec3; anchor_end?: Vec3; offset_px?: [number, number]; param_id?: string; show_when_param?: string; show_threshold?: number;
  unit?: string; min?: number; max?: number; warn_at?: number; color?: string;
  route?: "straight" | "orthogonal"; box_style?: "plain" | "card"; pulse?: boolean;
}

export interface AudioCueSpec { id: string; kind: "noise_rumble" | "noise_hiss" | "tone_alarm"; param_id: string; min_val: number; max_val: number; gain: number; freq_hz?: number; }
export interface KeyframeSpec { t: number; v: number | Vec3; ease: EaseKind; }
export interface TrackSpec { id: string; target: string; value_type: "scalar" | "vec3"; keyframes: KeyframeSpec[]; }
export interface StoryboardShotSpec { id: string; title: string; caption?: string; start_s: number; end_s: number; camera_position: Vec3; camera_target: Vec3; fov_deg: number; ease: EaseKind; cutaway_offset?: number; explode_factor?: number; }

export interface SceneIr {
  schema_version: "motion-scene-ir-v1"; scene_id: string; title: string; description?: string; provenance: ProvenanceLevel;
  domain_packs?: DomainPackId[]; units: { length: "m" | "mm" | "ft"; time: "s" }; scope_notice: string;
  solver: { fixed_dt_s: number; max_substeps: number; particle_capacity: number; rng_seed: number; duration_s: number; loop: boolean; };
  params: ParamSpec[]; rules: RuleSpec[]; joints?: KinematicJointSpec[]; sim_network?: SimNetworkSpec; scenarios?: SimScenarioSpec[]; lighting?: LightingSpec;
  camera: { position: Vec3; target: Vec3; fov_deg: number; projection: "perspective" | "orthographic"; path_mode?: CameraPathMode; };
  cutaway: CutawaySpec; materials: MaterialSpec[]; imported_assets?: ImportedAssetSpec[]; nodes: NodeSpec[];
  emitters: EmitterSpec[]; colliders: ColliderSpec[]; annotations: AnnotationSpec[]; audio_cues: AudioCueSpec[];
  storyboard?: StoryboardShotSpec[]; macro_assembly?: Record<string, unknown>; timeline: { tracks: TrackSpec[] };
}

export interface NodeTransformOverride { position?: Vec3; rotation_deg?: Vec3; scale?: Vec3; }

export interface EngineFrame {
  schema_version: "engine-frame-v1"; sim_time_s: number; step_index: number; status: "OK" | "DEGRADED_CLAMPED" | "HALTED_INVALID";
  camera_position: Vec3; camera_target: Vec3; camera_fov_deg: number; params: Record<string, number>;
  node_transforms?: Record<string, NodeTransformOverride>; explode_factor?: number;
  active_shot_id?: string | null; active_shot_title?: string | null; active_shot_caption?: string | null;
  particle_active_count: number; particle_capacity: number; particle_stride: number;
  node_slab_count?: number; node_slab_stride?: number;
  cutaway_offset?: number; cutaway_box_min?: Vec3; cutaway_box_max?: Vec3;
  sun_azimuth_deg?: number; sun_elevation_deg?: number;
  network_flows?: Record<string, number>;
  network_potentials?: Record<string, number>;
  network_levels?: Record<string, number>;
}

export interface ValidationIssue { path: string; message: string; }

export const PARTICLE_STRIDE = 8;
export const NODE_SLAB_STRIDE = 20;
export const CLIP_MASK_ALL = 0xffff;
export const CLIP_MASK_SHELL_WALLS = 0x1;
export const CLIP_MASK_STRUCTURE = 0x2;
export const CLIP_MASK_MEP = 0x4;

export function encodeRevealAxis(axis?: RevealAxis): number {
  switch (axis) { case "x": return 1; case "-x": return 2; case "-y": return 3; case "z": return 4; case "-z": return 5; default: return 0; }
}
export function packNodeSlabFlags(visible: boolean, axis?: RevealAxis): number {
  return visible ? ((encodeRevealAxis(axis) << 1) | 1) : 0;
}
export function unpackNodeSlabFlags(flags: number): { visible: boolean; revealAxisCode: number } {
  const bits = Math.round(flags);
  return (bits & 1) === 0 ? { visible: false, revealAxisCode: 0 } : { visible: true, revealAxisCode: (bits >> 1) & 7 };
}
