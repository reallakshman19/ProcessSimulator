//! Typed Rust structures matching `contracts/motion_scene_ir.schema.json`
//! plus strict fail-closed validation (no silent invented defaults).

use crate::easing::EaseKind;
use crate::expr::{extract_identifiers, validate_expr};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fmt;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationError {
    pub path: String,
    pub message: String,
}

impl fmt::Display for ValidationError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.path, self.message)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneIr {
    pub schema_version: String,
    pub scene_id: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    pub provenance: String,
    #[serde(default)]
    pub domain_packs: Vec<String>,
    pub units: UnitsSpec,
    pub scope_notice: String,
    pub solver: SolverSpec,
    pub params: Vec<ParamSpec>,
    pub rules: Vec<RuleSpec>,
    #[serde(default)]
    pub joints: Vec<KinematicJointSpec>,
    #[serde(default)]
    pub sim_network: Option<SimNetworkSpec>,
    #[serde(default)]
    pub scenarios: Vec<serde_json::Value>,
    #[serde(default)]
    pub lighting: Option<serde_json::Value>,
    pub camera: CameraSpec,
    pub cutaway: CutawaySpec,
    pub materials: Vec<MaterialSpec>,
    #[serde(default)]
    pub imported_assets: Vec<ImportedAssetSpec>,
    pub nodes: Vec<NodeSpec>,
    pub emitters: Vec<EmitterSpec>,
    pub colliders: Vec<ColliderSpec>,
    pub annotations: Vec<serde_json::Value>,
    pub audio_cues: Vec<serde_json::Value>,
    #[serde(default)]
    pub storyboard: Vec<StoryboardShotSpec>,
    #[serde(default)]
    pub macro_assembly: Option<serde_json::Value>,
    pub timeline: TimelineSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedAssetSpec {
    pub id: String,
    pub format: String,
    pub source_filename: String,
    pub source_sha256: String,
    pub source_unit: String,
    pub unit_source: String,
    pub scale_to_scene: f64,
    #[serde(default)]
    pub schema_tag: Option<String>,
    pub tessellation_status: String,
    pub provenance: String,
    #[serde(default)]
    pub summary: Option<serde_json::Value>,
    #[serde(default)]
    pub inline_payload_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnitsSpec {
    pub length: String,
    pub time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SolverSpec {
    pub fixed_dt_s: f64,
    pub max_substeps: u32,
    pub particle_capacity: usize,
    pub rng_seed: u64,
    pub duration_s: f64,
    #[serde(rename = "loop")]
    pub loop_timeline: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParamSpec {
    pub id: String,
    pub label: String,
    pub unit: String,
    pub value: f64,
    pub min: f64,
    pub max: f64,
    #[serde(default)]
    pub step: Option<f64>,
    pub provenance: String,
    pub control: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuleSpec {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub input_param: Option<String>,
    #[serde(default)]
    pub inlet_param: Option<String>,
    #[serde(default)]
    pub outlet_param: Option<String>,
    #[serde(default)]
    pub relief_param: Option<String>,
    pub output_param: String,
    #[serde(default)]
    pub set_high: Option<f64>,
    #[serde(default)]
    pub reset_low: Option<f64>,
    #[serde(default)]
    pub open_time_s: Option<f64>,
    #[serde(default)]
    pub close_time_s: Option<f64>,
    #[serde(default)]
    pub state_param: Option<String>,
    #[serde(default)]
    pub in_min: Option<f64>,
    #[serde(default)]
    pub in_max: Option<f64>,
    #[serde(default)]
    pub out_min: Option<f64>,
    #[serde(default)]
    pub out_max: Option<f64>,
    #[serde(default)]
    pub gain: Option<f64>,
    #[serde(default)]
    pub amplitude: Option<f64>,
    #[serde(default)]
    pub frequency_hz: Option<f64>,
    #[serde(default)]
    pub bias: Option<f64>,
    #[serde(default)]
    pub expression: Option<String>,
    #[serde(default)]
    pub points: Option<Vec<[f64; 2]>>,
    #[serde(default)]
    pub setpoint: Option<f64>,
    #[serde(default)]
    pub setpoint_param: Option<String>,
    #[serde(default)]
    pub kp: Option<f64>,
    #[serde(default)]
    pub ki: Option<f64>,
    #[serde(default)]
    pub kd: Option<f64>,
    #[serde(default)]
    pub reverse_acting: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimCompartmentSpec {
    pub id: String,
    #[serde(default)]
    pub label: Option<String>,
    pub capacity: f64,
    pub initial_inventory: f64,
    #[serde(default)]
    pub potential_min: Option<f64>,
    #[serde(default)]
    pub potential_max: Option<f64>,
    #[serde(default)]
    pub gamma: Option<f64>,
    #[serde(default)]
    pub is_boundary: bool,
    #[serde(default)]
    pub source_rate: Option<f64>,
    #[serde(default)]
    pub source_param: Option<String>,
    #[serde(default)]
    pub source_gain: Option<f64>,
    #[serde(default)]
    pub scalars: std::collections::HashMap<String, f64>,
    #[serde(default)]
    pub scalar_sources: std::collections::HashMap<String, f64>,
    #[serde(default)]
    pub scalar_source_params: std::collections::HashMap<String, String>,
    #[serde(default)]
    pub inventory_param: Option<String>,
    #[serde(default)]
    pub potential_param: Option<String>,
    #[serde(default)]
    pub level_param: Option<String>,
    #[serde(default)]
    pub scalar_params: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimFlowLinkSpec {
    pub id: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub exchange_scalar: Option<String>,
    pub from_compartment: String,
    pub to_compartment: String,
    pub conductance: f64,
    #[serde(default)]
    pub exponent: Option<f64>,
    #[serde(default)]
    pub opening_param: Option<String>,
    #[serde(default)]
    pub opening_scale: Option<f64>,
    #[serde(default)]
    pub boost_param: Option<String>,
    #[serde(default)]
    pub boost_gain: Option<f64>,
    #[serde(default)]
    pub elevation_delta: Option<f64>,
    #[serde(default)]
    pub gravity_coeff: Option<f64>,
    #[serde(default)]
    pub one_way: bool,
    #[serde(default)]
    pub relief_threshold: Option<f64>,
    #[serde(default)]
    pub delay_s: Option<f64>,
    #[serde(default)]
    pub flow_param: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SimNetworkSpec {
    #[serde(default)]
    pub compartments: Vec<SimCompartmentSpec>,
    #[serde(default)]
    pub links: Vec<SimFlowLinkSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KinematicJointSpec {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub target_node_id: Option<String>,
    #[serde(default)]
    pub driver_node_id: Option<String>,
    #[serde(default)]
    pub driven_node_id: Option<String>,
    #[serde(default)]
    pub axis: Option<[f64; 3]>,
    #[serde(default)]
    pub angle_param: Option<String>,
    #[serde(default)]
    pub travel_param: Option<String>,
    #[serde(default)]
    pub multiplier: Option<f64>,
    #[serde(default)]
    pub offset_deg: Option<f64>,
    #[serde(default)]
    pub offset: Option<f64>,
    #[serde(default)]
    pub ratio: Option<f64>,
    #[serde(default)]
    pub target_tags: Vec<String>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub direction: Option<[f64; 3]>,
    #[serde(default)]
    pub factor_param: Option<String>,
    #[serde(default)]
    pub step_spacing: Option<f64>,
    #[serde(default)]
    pub crank_node_id: Option<String>,
    #[serde(default)]
    pub rod_node_id: Option<String>,
    #[serde(default)]
    pub slider_node_id: Option<String>,
    #[serde(default)]
    pub crank_radius: Option<f64>,
    #[serde(default)]
    pub rod_length: Option<f64>,
    #[serde(default)]
    pub origin: Option<[f64; 3]>,
    #[serde(default)]
    pub upper_node_id: Option<String>,
    #[serde(default)]
    pub lower_node_id: Option<String>,
    #[serde(default)]
    pub effector_node_id: Option<String>,
    #[serde(default)]
    pub upper_length: Option<f64>,
    #[serde(default)]
    pub lower_length: Option<f64>,
    #[serde(default)]
    pub target_x_param: Option<String>,
    #[serde(default)]
    pub target_y_param: Option<String>,
    #[serde(default)]
    pub target_pos: Option<[f64; 3]>,
    #[serde(default)]
    pub bend_direction: Option<f64>,
    #[serde(default)]
    pub plane: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CameraSpec {
    pub position: [f64; 3],
    pub target: [f64; 3],
    pub fov_deg: f64,
    pub projection: String,
    #[serde(default)]
    pub path_mode: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CutawaySpec {
    pub enabled: bool,
    #[serde(default)]
    pub mode: Option<String>,
    pub axis: String,
    pub offset: f64,
    pub invert: bool,
    #[serde(default)]
    pub box_min: Option<[f64; 3]>,
    #[serde(default)]
    pub box_max: Option<[f64; 3]>,
    #[serde(default)]
    pub affect_mask: Option<u32>,
    #[serde(default)]
    pub cap_fill: Option<bool>,
    #[serde(default)]
    pub cap_color: Option<String>,
    #[serde(default)]
    pub cap_hatch: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MaterialSpec {
    pub id: String,
    pub preset: String,
    pub color: String,
    #[serde(default)]
    pub emissive: Option<String>,
    pub metalness: f64,
    pub roughness: f64,
    pub opacity: f64,
    #[serde(default)]
    pub wave_amp: Option<f64>,
    #[serde(default)]
    pub wave_speed: Option<f64>,
    #[serde(default)]
    pub flow_stripe: Option<bool>,
    #[serde(default)]
    pub flow_speed: Option<f64>,
    #[serde(default)]
    pub flow_color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeSpec {
    pub id: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub material_id: Option<String>,
    #[serde(default)]
    pub asset_id: Option<String>,
    pub position: [f64; 3],
    pub rotation_deg: [f64; 3],
    pub scale: [f64; 3],
    pub visible: bool,
    #[serde(default)]
    pub clippable: Option<bool>,
    #[serde(default)]
    pub explode_vector: Option<[f64; 3]>,
    #[serde(default)]
    pub pivot: Option<[f64; 3]>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub clip_mask: Option<u32>,
    #[serde(default)]
    pub instance_key: Option<String>,
    #[serde(default)]
    pub reveal: Option<serde_json::Value>,
    #[serde(default)]
    pub geom: Option<serde_json::Value>,
    #[serde(default)]
    pub bindings: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmitterSpec {
    pub id: String,
    pub origin: [f64; 3],
    #[serde(default)]
    pub jitter: Option<[f64; 3]>,
    pub direction: [f64; 3],
    pub spread_deg: f64,
    pub speed_min: f64,
    pub speed_max: f64,
    pub rate_per_s: f64,
    pub life_s: f64,
    pub size: f64,
    pub phase_id: u32,
    pub color: String,
    pub gravity: [f64; 3],
    pub drag: f64,
    #[serde(default)]
    pub rate_param: Option<String>,
    #[serde(default)]
    pub speed_param: Option<String>,
    #[serde(default)]
    pub style: Option<String>,
    #[serde(default)]
    pub glow: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ColliderSpec {
    pub id: String,
    pub kind: String,
    pub center: [f64; 3],
    pub half_extents: [f64; 3],
    pub restitution: f64,
    #[serde(default)]
    pub y_floor: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoryboardShotSpec {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub caption: Option<String>,
    pub start_s: f64,
    pub end_s: f64,
    pub camera_position: [f64; 3],
    pub camera_target: [f64; 3],
    pub fov_deg: f64,
    pub ease: EaseKind,
    #[serde(default)]
    pub cutaway_offset: Option<f64>,
    #[serde(default)]
    pub explode_factor: Option<f64>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineSpec {
    pub tracks: Vec<TrackSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackSpec {
    pub id: String,
    pub target: String,
    pub value_type: String,
    pub keyframes: Vec<KeyframeSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum KeyframeValue {
    Scalar(f64),
    Vec3([f64; 3]),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyframeSpec {
    pub t: f64,
    pub v: KeyframeValue,
    pub ease: EaseKind,
}

fn is_valid_sha256(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

/// Fail-closed structural and semantic validation of a SceneIr document.
pub fn validate_scene(ir: &SceneIr) -> Result<(), Vec<ValidationError>> {
    let mut errs = Vec::new();
    let push = |errs: &mut Vec<ValidationError>, path: &str, msg: &str| {
        errs.push(ValidationError {
            path: path.to_string(),
            message: msg.to_string(),
        });
    };

    if !matches!(ir.units.length.as_str(), "m" | "mm" | "ft") || ir.units.time != "s" {
        push(&mut errs, "units", "Expected m, mm or ft and seconds");
    }
    if ir.schema_version != "motion-scene-ir-v1" {
        push(&mut errs, "schema_version", "Expected 'motion-scene-ir-v1'");
    }
    if ir.solver.fixed_dt_s <= 0.0
        || ir.solver.fixed_dt_s > 0.05
        || !ir.solver.fixed_dt_s.is_finite()
    {
        push(
            &mut errs,
            "solver.fixed_dt_s",
            "Must be finite and strictly positive, max 0.05",
        );
    }
    if ir.solver.max_substeps < 1 || ir.solver.max_substeps > 32 {
        push(&mut errs, "solver.max_substeps", "Must be in 1..=32");
    }
    if ir.solver.duration_s <= 0.0 || !ir.solver.duration_s.is_finite() {
        push(&mut errs, "solver.duration_s", "Must be finite and > 0");
    }
    if ir.solver.particle_capacity > 20_000 {
        push(&mut errs, "solver.particle_capacity", "Must be <= 20000");
    }
    if ir.cutaway.mode.as_deref() == Some("box") {
        match (ir.cutaway.box_min, ir.cutaway.box_max) {
            (Some(bmin), Some(bmax))
                if bmin.iter().chain(bmax.iter()).all(|v| v.is_finite())
                    && bmin[0] < bmax[0]
                    && bmin[1] < bmax[1]
                    && bmin[2] < bmax[2] => {}
            _ => push(
                &mut errs,
                "cutaway",
                "Box cutaway requires finite box_min < box_max on all axes",
            ),
        }
    }

    let mut param_ids = HashSet::new();
    for (i, p) in ir.params.iter().enumerate() {
        if !param_ids.insert(p.id.as_str()) {
            push(
                &mut errs,
                &format!("params[{i}].id"),
                "Duplicate parameter id",
            );
        }
        if !(p.value.is_finite() && p.min.is_finite() && p.max.is_finite()) {
            push(
                &mut errs,
                &format!("params[{i}]"),
                "Non-finite param number",
            );
        } else if p.min > p.max {
            push(&mut errs, &format!("params[{i}]"), "min must be <= max");
        }
    }

    let mut mat_ids = HashSet::new();
    for (i, m) in ir.materials.iter().enumerate() {
        if !mat_ids.insert(m.id.as_str()) {
            push(
                &mut errs,
                &format!("materials[{i}].id"),
                "Duplicate material id",
            );
        }
    }

    let mut asset_ids = HashSet::new();
    for (i, a) in ir.imported_assets.iter().enumerate() {
        if !asset_ids.insert(a.id.as_str()) {
            push(
                &mut errs,
                &format!("imported_assets[{i}].id"),
                "Duplicate asset id",
            );
        }
        if !matches!(a.format.as_str(), "glb" | "dxf" | "step" | "uxml" | "ifc") {
            push(
                &mut errs,
                &format!("imported_assets[{i}].format"),
                "Unsupported format",
            );
        }
        if !matches!(a.source_unit.as_str(), "m" | "mm" | "cm" | "in" | "ft") {
            push(
                &mut errs,
                &format!("imported_assets[{i}].source_unit"),
                "Explicit source unit required",
            );
        }
        if !a.scale_to_scene.is_finite() || a.scale_to_scene <= 0.0 {
            push(
                &mut errs,
                &format!("imported_assets[{i}].scale_to_scene"),
                "Must be finite and > 0",
            );
        }
        if !is_valid_sha256(&a.source_sha256) {
            push(
                &mut errs,
                &format!("imported_assets[{i}].source_sha256"),
                "Expected 64-char lowercase hex SHA-256",
            );
        }
    }

    let mut node_ids = HashSet::new();
    let mut parent_map = HashMap::new();
    for (i, n) in ir.nodes.iter().enumerate() {
        if !node_ids.insert(n.id.as_str()) {
            push(&mut errs, &format!("nodes[{i}].id"), "Duplicate node id");
        }
        parent_map.insert(n.id.as_str(), n.parent_id.as_deref());
    }
    for (i, n) in ir.nodes.iter().enumerate() {
        let mut seen = HashSet::from([n.id.as_str()]);
        let mut cur = n.parent_id.as_deref();
        while let Some(pid) = cur {
            if !node_ids.contains(pid) || !seen.insert(pid) {
                push(
                    &mut errs,
                    &format!("nodes[{i}].parent_id"),
                    "Invalid or circular parent reference",
                );
                break;
            }
            cur = parent_map.get(pid).copied().flatten();
        }
        if let Some(mid) = &n.material_id {
            if !mat_ids.contains(mid.as_str()) {
                push(
                    &mut errs,
                    &format!("nodes[{i}].material_id"),
                    "Unknown material id",
                );
            }
        }
        if let Some(geom) = &n.geom {
            for key in [
                "width",
                "height",
                "depth",
                "radius",
                "length",
                "max_height",
                "tube",
            ] {
                if let Some(v) = geom.get(key) {
                    if !v.as_f64().is_some_and(|x| x.is_finite() && x > 0.0) {
                        push(
                            &mut errs,
                            &format!("nodes[{i}].geom.{key}"),
                            "Invalid dimension",
                        );
                    }
                }
            }
            if let Some(size) = geom.get("size") {
                if !size.as_array().is_some_and(|v| {
                    v.len() == 3 && v.iter().all(|d| d.as_f64().is_some_and(|x| x > 0.0))
                }) {
                    push(&mut errs, &format!("nodes[{i}].geom.size"), "Invalid size");
                }
            }
        }
        if n.kind == "imported_mesh" {
            match &n.asset_id {
                Some(aid) if asset_ids.contains(aid.as_str()) => {}
                Some(_) => push(
                    &mut errs,
                    &format!("nodes[{i}].asset_id"),
                    "Unknown imported asset id",
                ),
                None => push(
                    &mut errs,
                    &format!("nodes[{i}].asset_id"),
                    "imported_mesh requires asset_id",
                ),
            }
        }
    }

    for (i, r) in ir.rules.iter().enumerate() {
        if !matches!(
            r.kind.as_str(),
            "expr"
                | "table_1d"
                | "pid"
                | "linear_map"
                | "clamp"
                | "threshold_hysteresis"
                | "sine_wave"
                | "integrator_balance"
        ) {
            push(&mut errs, &format!("rules[{i}].kind"), "Unknown rule kind");
        }
        if matches!(r.kind.as_str(), "pid" | "clamp") {
            let bounds = ir
                .params
                .iter()
                .find(|p| p.id == r.output_param)
                .filter(|_| r.kind == "pid")
                .map(|p| (p.min, p.max))
                .unwrap_or((0.0, 1.0));
            if r.out_min.unwrap_or(bounds.0) > r.out_max.unwrap_or(bounds.1) {
                push(&mut errs, &format!("rules[{i}]"), "Reversed output bounds");
            }
        }
        if !param_ids.contains(r.output_param.as_str()) {
            push(
                &mut errs,
                &format!("rules[{i}].output_param"),
                "Unknown output parameter",
            );
        }
        if r.kind == "expr" {
            match &r.expression {
                Some(ex) if !ex.trim().is_empty() => {
                    if let Err(e) = validate_expr(ex) {
                        push(&mut errs, &format!("rules[{i}].expression"), &e);
                    } else if let Ok(ids) = extract_identifiers(ex) {
                        for ident in ids {
                            if !param_ids.contains(ident.as_str()) {
                                push(
                                    &mut errs,
                                    &format!("rules[{i}].expression"),
                                    &format!("Unknown param '{ident}'"),
                                );
                            }
                        }
                    }
                }
                _ => push(
                    &mut errs,
                    &format!("rules[{i}].expression"),
                    "expr rule requires expression",
                ),
            }
        }
        if r.kind == "table_1d" {
            match &r.points {
                Some(pts) if pts.len() >= 2 => {
                    let mut px = f64::NEG_INFINITY;
                    for (k, pt) in pts.iter().enumerate() {
                        if !(pt[0].is_finite() && pt[1].is_finite() && pt[0] > px) {
                            push(
                                &mut errs,
                                &format!("rules[{i}].points[{k}]"),
                                "X must strictly increase",
                            );
                        }
                        px = pt[0];
                    }
                }
                _ => push(
                    &mut errs,
                    &format!("rules[{i}].points"),
                    "table_1d needs >= 2 points",
                ),
            }
        }
        if r.kind == "threshold_hysteresis" {
            let hi = r.set_high.unwrap_or(f64::NAN);
            let lo = r.reset_low.unwrap_or(f64::NAN);
            if !(hi.is_finite() && lo.is_finite() && lo < hi) {
                push(
                    &mut errs,
                    &format!("rules[{i}]"),
                    "threshold_hysteresis requires reset_low < set_high",
                );
            }
            if let Some(ot) = r.open_time_s {
                if !ot.is_finite() || ot <= 0.0 {
                    push(
                        &mut errs,
                        &format!("rules[{i}].open_time_s"),
                        "Must be finite and > 0",
                    );
                }
            }
            if let Some(ct) = r.close_time_s {
                if !ct.is_finite() || ct <= 0.0 {
                    push(
                        &mut errs,
                        &format!("rules[{i}].close_time_s"),
                        "Must be finite and > 0",
                    );
                }
            }
        }
        if r.kind == "pid" {
            if !r
                .input_param
                .as_deref()
                .map(|p| param_ids.contains(p))
                .unwrap_or(false)
            {
                push(
                    &mut errs,
                    &format!("rules[{i}].input_param"),
                    "PID requires valid input_param (PV)",
                );
            }
            if let Some(sp) = r.setpoint_param.as_deref() {
                if !param_ids.contains(sp) {
                    push(
                        &mut errs,
                        &format!("rules[{i}].setpoint_param"),
                        "Unknown PID setpoint_param",
                    );
                }
            }
        }
    }

    if let Some(net) = &ir.sim_network {
        let mut comp_ids = HashSet::new();
        for (i, c) in net.compartments.iter().enumerate() {
            if c.id.trim().is_empty() || !comp_ids.insert(c.id.as_str()) {
                push(
                    &mut errs,
                    &format!("sim_network.compartments[{i}].id"),
                    "Missing or duplicate compartment id",
                );
            }
            if !c.initial_inventory.is_finite()
                || c.initial_inventory < 0.0
                || c.initial_inventory > c.capacity
            {
                push(
                    &mut errs,
                    &format!("sim_network.compartments[{i}].initial_inventory"),
                    "Inventory outside capacity",
                );
            }
            if !c.capacity.is_finite() || c.capacity <= 0.0 {
                push(
                    &mut errs,
                    &format!("sim_network.compartments[{i}].capacity"),
                    "Capacity must be > 0",
                );
            }
        }
        for (i, lk) in net.links.iter().enumerate() {
            if !comp_ids.contains(lk.from_compartment.as_str()) {
                push(
                    &mut errs,
                    &format!("sim_network.links[{i}].from_compartment"),
                    "Unknown from_compartment",
                );
            }
            if !comp_ids.contains(lk.to_compartment.as_str()) {
                push(
                    &mut errs,
                    &format!("sim_network.links[{i}].to_compartment"),
                    "Unknown to_compartment",
                );
            }
            if !lk.conductance.is_finite() || lk.conductance < 0.0 {
                push(
                    &mut errs,
                    &format!("sim_network.links[{i}].conductance"),
                    "Conductance must be >= 0",
                );
            }
        }
    }

    for (i, t) in ir.timeline.tracks.iter().enumerate() {
        if t.keyframes.is_empty() {
            push(
                &mut errs,
                &format!("timeline.tracks[{i}].keyframes"),
                "Track must contain >= 1 keyframe",
            );
        }
        if t.target == "assembly.explode" && t.value_type != "scalar" {
            push(
                &mut errs,
                &format!("timeline.tracks[{i}].value_type"),
                "assembly.explode track requires scalar",
            );
        }
        if let Some(rest) = t.target.strip_prefix("node.") {
            let parts: Vec<&str> = rest.split('.').collect();
            if parts.len() != 2 || !matches!(parts[1], "position" | "rotation_deg" | "scale") {
                push(
                    &mut errs,
                    &format!("timeline.tracks[{i}].target"),
                    "Node target must be node.<id>.position|rotation_deg|scale",
                );
            } else if !node_ids.contains(parts[0]) {
                push(
                    &mut errs,
                    &format!("timeline.tracks[{i}].target"),
                    "Unknown node id in track target",
                );
            } else if t.value_type != "vec3" {
                push(
                    &mut errs,
                    &format!("timeline.tracks[{i}].value_type"),
                    "Node transform track requires vec3",
                );
            }
        }
        let mut prev_t = -1.0;
        for (k, kf) in t.keyframes.iter().enumerate() {
            if !kf.t.is_finite() || kf.t < 0.0 || kf.t <= prev_t {
                push(
                    &mut errs,
                    &format!("timeline.tracks[{i}].keyframes[{k}].t"),
                    "Keyframe times must be finite, >= 0, strictly increasing",
                );
            }
            prev_t = kf.t;
            match (&t.value_type[..], &kf.v) {
                ("scalar", KeyframeValue::Scalar(v)) if v.is_finite() => {}
                ("vec3", KeyframeValue::Vec3(v)) if v.iter().all(|c| c.is_finite()) => {}
                _ => push(
                    &mut errs,
                    &format!("timeline.tracks[{i}].keyframes[{k}].v"),
                    "Keyframe value type mismatch or non-finite",
                ),
            }
        }
    }

    if errs.is_empty() {
        Ok(())
    } else {
        Err(errs)
    }
}
