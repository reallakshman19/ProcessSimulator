//! Headless fixed-timestep MotionEngine orchestrating IR, universal Compartment-Link
//! flow networks, PID + rule engine, timeline (including section-box & sun tracks),
//! rigid kinematics (revolute, prismatic, gear, explode, crank_slider, 2-bone IK),
//! topological world-matrix node_slab, and particles.

use crate::ir::{validate_scene, SceneIr, ValidationError};
use crate::network::NetworkRuntime;
use crate::particles::{ParticleSystem, PARTICLE_STRIDE};
use crate::rules::{step_rules, RuleRuntime};
use crate::timeline::{eval_scalar_track, eval_vec3_catmull_rom_track, eval_vec3_track};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const NODE_SLAB_STRIDE: usize = 20;

#[inline]
fn encode_reveal_axis(axis: Option<&str>) -> u32 {
    match axis {
        Some("x") => 1,
        Some("-x") => 2,
        Some("-y") => 3,
        Some("z") => 4,
        Some("-z") => 5,
        _ => 0,
    }
}

#[inline]
fn pack_node_flags(visible: bool, axis: Option<&str>) -> f32 {
    if !visible {
        0.0
    } else {
        ((encode_reveal_axis(axis) << 1) | 1) as f32
    }
}

#[inline]
pub fn solve_ik_2bone_2d(
    dx: f64,
    dy: f64,
    l1: f64,
    l2: f64,
    bend_dir: f64,
) -> (f64, f64, f64, f64, f64, f64) {
    let min_r = (l1 - l2).abs() + 1e-4;
    let max_r = (l1 + l2 - 1e-4).max(min_r);
    let d = dx.hypot(dy).clamp(min_r, max_r);
    let base_ang = dy.atan2(dx);
    let cos_a = ((l1 * l1 + d * d - l2 * l2) / (2.0 * l1 * d)).clamp(-1.0, 1.0);
    let cos_b = ((l1 * l1 + l2 * l2 - d * d) / (2.0 * l1 * l2)).clamp(-1.0, 1.0);
    let sgn = if bend_dir < 0.0 { -1.0 } else { 1.0 };
    let th1 = base_ang + sgn * cos_a.acos();
    let th2_world = th1 - sgn * (std::f64::consts::PI - cos_b.acos());
    let (ex, ey) = (l1 * th1.cos(), l1 * th1.sin());
    let (wx, wy) = (ex + l2 * th2_world.cos(), ey + l2 * th2_world.sin());
    let r2d = 180.0 / std::f64::consts::PI;
    (th1 * r2d, th2_world * r2d, ex, ey, wx, wy)
}

#[inline]
pub fn solve_crank_slider_2d(angle_deg: f64, r: f64, l: f64) -> (f64, f64, f64, f64) {
    let th = angle_deg.to_radians();
    let (px, py) = (r * th.cos(), r * th.sin());
    let safe_l = l.max(r + 1e-4);
    let sx = px + (safe_l * safe_l - py * py).max(1e-8).sqrt();
    let rod_ang = (-(py / safe_l).clamp(-1.0, 1.0)).asin().to_degrees();
    (px, py, sx, rod_ang)
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct NodeTransformOverride {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<[f64; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation_deg: Option<[f64; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<[f64; 3]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineFrame {
    pub schema_version: String,
    pub sim_time_s: f64,
    pub step_index: u64,
    pub status: String,
    pub camera_position: [f64; 3],
    pub camera_target: [f64; 3],
    pub camera_fov_deg: f64,
    pub params: HashMap<String, f64>,
    #[serde(default)]
    pub node_transforms: HashMap<String, NodeTransformOverride>,
    #[serde(default)]
    pub explode_factor: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_shot_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_shot_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_shot_caption: Option<String>,
    pub particle_active_count: usize,
    pub particle_capacity: usize,
    pub particle_stride: usize,
    pub node_slab_count: usize,
    pub node_slab_stride: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cutaway_offset: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cutaway_box_min: Option<[f64; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cutaway_box_max: Option<[f64; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sun_azimuth_deg: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sun_elevation_deg: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub network_flows: Option<HashMap<String, f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub network_potentials: Option<HashMap<String, f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub network_levels: Option<HashMap<String, f64>>,
}

#[derive(Debug, Clone)]
struct CompiledNodeSlot {
    scene_node_idx: usize,
    id: String,
    parent_slot: Option<usize>,
}

fn compile_topo_nodes(scene: &SceneIr) -> (Vec<CompiledNodeSlot>, HashMap<String, usize>) {
    let n = scene.nodes.len();
    let id_to_scene: HashMap<&str, usize> = scene
        .nodes
        .iter()
        .enumerate()
        .map(|(i, nd)| (nd.id.as_str(), i))
        .collect();
    let mut visited = vec![0u8; n];
    let mut order = Vec::with_capacity(n);
    fn dfs(
        u: usize,
        scene: &SceneIr,
        id_to_scene: &HashMap<&str, usize>,
        visited: &mut [u8],
        order: &mut Vec<usize>,
    ) {
        if visited[u] != 0 {
            return;
        }
        visited[u] = 1;
        if let Some(pid) = scene.nodes[u].parent_id.as_deref() {
            if let Some(&p_idx) = id_to_scene.get(pid) {
                if visited[p_idx] == 0 {
                    dfs(p_idx, scene, id_to_scene, visited, order);
                }
            }
        }
        visited[u] = 2;
        order.push(u);
    }
    for i in 0..n {
        dfs(i, scene, &id_to_scene, &mut visited, &mut order);
    }
    let mut id_to_slot = HashMap::with_capacity(n);
    let mut slots = Vec::with_capacity(n);
    for (slot_idx, &scene_idx) in order.iter().enumerate() {
        let nd = &scene.nodes[scene_idx];
        let parent_slot = nd
            .parent_id
            .as_deref()
            .and_then(|pid| id_to_slot.get(pid).copied());
        id_to_slot.insert(nd.id.clone(), slot_idx);
        slots.push(CompiledNodeSlot {
            scene_node_idx: scene_idx,
            id: nd.id.clone(),
            parent_slot,
        });
    }
    (slots, id_to_slot)
}

#[inline]
fn compose_mat4_xyz_pivot(
    pos: [f64; 3],
    rot_deg: [f64; 3],
    scl: [f64; 3],
    pivot: [f64; 3],
) -> [f32; 16] {
    let d2r = std::f64::consts::PI / 180.0;
    let (sx, cx) = (rot_deg[0] * d2r).sin_cos();
    let (sy, cy) = (rot_deg[1] * d2r).sin_cos();
    let (sz, cz) = (rot_deg[2] * d2r).sin_cos();
    let a00 = (cy * cz) * scl[0];
    let a10 = (cx * sz + sx * sy * cz) * scl[0];
    let a20 = (sx * sz - cx * sy * cz) * scl[0];
    let a01 = (-cy * sz) * scl[1];
    let a11 = (cx * cz - sx * sy * sz) * scl[1];
    let a21 = (sx * cz + cx * sy * sz) * scl[1];
    let a02 = sy * scl[2];
    let a12 = (-sx * cy) * scl[2];
    let a22 = (cx * cy) * scl[2];
    let tx = pos[0] + pivot[0] - (a00 * pivot[0] + a01 * pivot[1] + a02 * pivot[2]);
    let ty = pos[1] + pivot[1] - (a10 * pivot[0] + a11 * pivot[1] + a12 * pivot[2]);
    let tz = pos[2] + pivot[2] - (a20 * pivot[0] + a21 * pivot[1] + a22 * pivot[2]);
    [
        a00 as f32, a10 as f32, a20 as f32, 0.0, a01 as f32, a11 as f32, a21 as f32, 0.0,
        a02 as f32, a12 as f32, a22 as f32, 0.0, tx as f32, ty as f32, tz as f32, 1.0,
    ]
}

#[inline]
fn mul_mat4_col_major(a: &[f32; 16], b: &[f32; 16]) -> [f32; 16] {
    let mut out = [0.0f32; 16];
    for col in 0..4 {
        let (b0, b1, b2, b3) = (b[col * 4], b[col * 4 + 1], b[col * 4 + 2], b[col * 4 + 3]);
        for row in 0..4 {
            out[col * 4 + row] = a[row] * b0 + a[4 + row] * b1 + a[8 + row] * b2 + a[12 + row] * b3;
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct MotionEngine {
    scene: SceneIr,
    sim_time_s: f64,
    step_index: u64,
    accum_s: f64,
    params: HashMap<String, f64>,
    limits: HashMap<String, (f64, f64)>,
    overrides: HashMap<String, f64>,
    rule_runtimes: Vec<RuleRuntime>,
    network: NetworkRuntime,
    node_transforms: HashMap<String, NodeTransformOverride>,
    explode_factor: f64,
    explode_override: Option<f64>,
    particles: ParticleSystem,
    camera_position: [f64; 3],
    camera_target: [f64; 3],
    camera_fov_deg: f64,
    cutaway_offset: Option<f64>,
    cutaway_box_min: Option<[f64; 3]>,
    cutaway_box_max: Option<[f64; 3]>,
    sun_azimuth_deg: Option<f64>,
    sun_elevation_deg: Option<f64>,
    compiled_nodes: Vec<CompiledNodeSlot>,
    id_to_slot: HashMap<String, usize>,
    world_mats: Vec<[f32; 16]>,
    node_slab: Vec<f32>,
}

impl MotionEngine {
    pub fn from_json(json_str: &str) -> Result<Self, String> {
        let scene: SceneIr =
            serde_json::from_str(json_str).map_err(|e| format!("JSON parse error: {e}"))?;
        Self::new(scene).map_err(|errs| {
            errs.into_iter()
                .map(|e| e.to_string())
                .collect::<Vec<_>>()
                .join("; ")
        })
    }

    pub fn new(scene: SceneIr) -> Result<Self, Vec<ValidationError>> {
        validate_scene(&scene)?;
        let (mut params, mut limits) = (HashMap::new(), HashMap::new());
        for p in &scene.params {
            params.insert(p.id.clone(), p.value);
            limits.insert(p.id.clone(), (p.min, p.max));
        }
        let rule_runtimes = vec![RuleRuntime::default(); scene.rules.len()];
        let network = NetworkRuntime::new(scene.sim_network.clone());
        let particles = ParticleSystem::new(
            scene.solver.particle_capacity,
            scene.emitters.len(),
            scene.solver.rng_seed,
        );
        let (cam_pos, cam_tgt, cam_fov) = (
            scene.camera.position,
            scene.camera.target,
            scene.camera.fov_deg,
        );
        let (compiled_nodes, id_to_slot) = compile_topo_nodes(&scene);
        let n_nodes = compiled_nodes.len();
        let mut eng = Self {
            scene,
            sim_time_s: 0.0,
            step_index: 0,
            accum_s: 0.0,
            params,
            limits,
            overrides: HashMap::new(),
            rule_runtimes,
            network,
            node_transforms: HashMap::new(),
            explode_factor: 0.0,
            explode_override: None,
            particles,
            camera_position: cam_pos,
            camera_target: cam_tgt,
            camera_fov_deg: cam_fov,
            cutaway_offset: None,
            cutaway_box_min: None,
            cutaway_box_max: None,
            sun_azimuth_deg: None,
            sun_elevation_deg: None,
            compiled_nodes,
            id_to_slot,
            world_mats: vec![[0.0; 16]; n_nodes],
            node_slab: vec![0.0; n_nodes * NODE_SLAB_STRIDE],
        };
        eng.network.write_back_params(&mut eng.params, &eng.limits);
        eng.apply_timeline();
        eng.rebuild_node_slab();
        Ok(eng)
    }

    pub fn set_param_override(&mut self, id: &str, value: f64) {
        if value.is_finite() {
            if let Some((lo, hi)) = self.limits.get(id).copied() {
                let clamped = value.clamp(lo, hi);
                self.overrides.insert(id.to_string(), clamped);
                self.params.insert(id.to_string(), clamped);
            }
        }
    }
    pub fn clear_param_override(&mut self, id: &str) {
        self.overrides.remove(id);
    }
    pub fn set_explode_override(&mut self, value: Option<f64>) {
        self.explode_override = value.filter(|v| v.is_finite()).map(|v| v.clamp(0.0, 1.0));
        self.rebuild_node_slab();
    }
    pub fn seek(&mut self, time_s: f64) {
        let dur = self.scene.solver.duration_s;
        self.sim_time_s = if self.scene.solver.loop_timeline {
            time_s.rem_euclid(dur)
        } else {
            time_s.clamp(0.0, dur)
        };
        self.apply_timeline();
        for (k, v) in &self.overrides {
            self.params.insert(k.clone(), *v);
        }
        self.rebuild_node_slab();
    }
    pub fn reset(&mut self) {
        self.sim_time_s = 0.0;
        self.step_index = 0;
        self.accum_s = 0.0;
        self.overrides.clear();
        self.node_transforms.clear();
        self.explode_factor = 0.0;
        self.explode_override = None;
        for p in &self.scene.params {
            self.params.insert(p.id.clone(), p.value);
        }
        for rt in &mut self.rule_runtimes {
            *rt = RuleRuntime::default();
        }
        self.network.reset();
        self.network
            .write_back_params(&mut self.params, &self.limits);
        self.particles.reset(self.scene.solver.rng_seed);
        self.camera_position = self.scene.camera.position;
        self.camera_target = self.scene.camera.target;
        self.camera_fov_deg = self.scene.camera.fov_deg;
        self.apply_timeline();
        self.rebuild_node_slab();
    }
    pub fn step(&mut self, dt_frame_s: f64) -> EngineFrame {
        if !dt_frame_s.is_finite() || dt_frame_s < 0.0 {
            return self.snapshot("HALTED_INVALID");
        }
        let fixed = self.scene.solver.fixed_dt_s;
        self.accum_s += dt_frame_s.min(fixed * self.scene.solver.max_substeps as f64);
        let mut substeps = 0u32;
        while self.accum_s >= fixed && substeps < self.scene.solver.max_substeps {
            self.accum_s -= fixed;
            self.step_fixed(fixed);
            substeps += 1;
        }
        if substeps == 0 {
            for (k, v) in &self.overrides {
                self.params.insert(k.clone(), *v);
            }
            self.rebuild_node_slab();
        }
        self.snapshot("OK")
    }
    fn step_fixed(&mut self, dt: f64) {
        let dur = self.scene.solver.duration_s;
        self.sim_time_s += dt;
        if self.scene.solver.loop_timeline {
            if self.sim_time_s >= dur {
                self.sim_time_s -= dur;
            }
        } else if self.sim_time_s > dur {
            self.sim_time_s = dur;
        }
        self.apply_timeline();
        for (k, v) in &self.overrides {
            self.params.insert(k.clone(), *v);
        }
        self.network.step(&mut self.params, &self.limits, dt);
        let eff_sun_az = self
            .sun_azimuth_deg
            .or_else(|| {
                self.scene
                    .lighting
                    .as_ref()
                    .and_then(|l| l.get("sun_azimuth_deg"))
                    .and_then(|v| v.as_f64())
            })
            .unwrap_or(45.0);
        let eff_sun_el = self
            .sun_elevation_deg
            .or_else(|| {
                self.scene
                    .lighting
                    .as_ref()
                    .and_then(|l| l.get("sun_elevation_deg"))
                    .and_then(|v| v.as_f64())
            })
            .unwrap_or(52.0);
        for (id, value) in &self.overrides {
            self.params.insert(id.clone(), *value);
        }
        step_rules(
            &self.scene.rules,
            &self.overrides,
            &mut self.rule_runtimes,
            &mut self.params,
            &self.limits,
            self.sim_time_s,
            dt,
            eff_sun_az,
            eff_sun_el,
        );
        self.particles.step(
            &self.scene.emitters,
            &self.scene.colliders,
            &self.params,
            dt,
        );
        self.step_index += 1;
        self.rebuild_node_slab();
    }
    fn apply_timeline(&mut self) {
        self.node_transforms.clear();
        self.explode_factor = 0.0;
        self.cutaway_offset = None;
        self.cutaway_box_min = None;
        self.cutaway_box_max = None;
        self.sun_azimuth_deg = None;
        self.sun_elevation_deg = None;
        let use_spline = self.scene.camera.path_mode.as_deref() == Some("catmull_rom_spline");
        for track in &self.scene.timeline.tracks {
            if track.target == "camera.position" {
                if let Some(v) = if use_spline {
                    eval_vec3_catmull_rom_track(track, self.sim_time_s)
                } else {
                    eval_vec3_track(track, self.sim_time_s)
                } {
                    self.camera_position = v;
                }
            } else if track.target == "camera.target" {
                if let Some(v) = if use_spline {
                    eval_vec3_catmull_rom_track(track, self.sim_time_s)
                } else {
                    eval_vec3_track(track, self.sim_time_s)
                } {
                    self.camera_target = v;
                }
            } else if track.target == "assembly.explode" {
                if let Some(v) = eval_scalar_track(track, self.sim_time_s) {
                    self.explode_factor = v.clamp(0.0, 1.0);
                }
            } else if track.target == "camera.fov_deg" {
                if let Some(v) = eval_scalar_track(track, self.sim_time_s) {
                    self.camera_fov_deg = v.clamp(5.0, 120.0);
                }
            } else if track.target == "cutaway.offset" {
                if let Some(v) = eval_scalar_track(track, self.sim_time_s) {
                    self.cutaway_offset = Some(v);
                }
            } else if track.target == "cutaway.box_min" {
                if let Some(v) = eval_vec3_track(track, self.sim_time_s) {
                    self.cutaway_box_min = Some(v);
                }
            } else if track.target == "cutaway.box_max" {
                if let Some(v) = eval_vec3_track(track, self.sim_time_s) {
                    self.cutaway_box_max = Some(v);
                }
            } else if track.target == "lighting.sun_azimuth_deg" {
                if let Some(v) = eval_scalar_track(track, self.sim_time_s) {
                    self.sun_azimuth_deg = Some(v);
                }
            } else if track.target == "lighting.sun_elevation_deg" {
                if let Some(v) = eval_scalar_track(track, self.sim_time_s) {
                    self.sun_elevation_deg = Some(v.clamp(2.0, 89.0));
                }
            } else if let Some(pid) = track.target.strip_prefix("param.") {
                if !self.overrides.contains_key(pid) {
                    if let Some(v) = eval_scalar_track(track, self.sim_time_s) {
                        let (lo, hi) = self
                            .limits
                            .get(pid)
                            .copied()
                            .unwrap_or((f64::MIN, f64::MAX));
                        self.params.insert(pid.to_string(), v.clamp(lo, hi));
                    }
                }
            } else if let Some(rest) = track.target.strip_prefix("node.") {
                let mut parts = rest.split('.');
                if let (Some(node_id), Some(field)) = (parts.next(), parts.next()) {
                    if let Some(v) = eval_vec3_track(track, self.sim_time_s) {
                        let entry = self.node_transforms.entry(node_id.to_string()).or_default();
                        match field {
                            "position" => entry.position = Some(v),
                            "rotation_deg" => entry.rotation_deg = Some(v),
                            "scale" => entry.scale = Some(v),
                            _ => {}
                        }
                    }
                }
            }
        }
    }
    fn rebuild_node_slab(&mut self) {
        let n = self.compiled_nodes.len();
        if n == 0 {
            return;
        }
        let eff_explode = self.explode_override.unwrap_or(self.explode_factor);
        let (mut local_pos, mut local_rot, mut local_scl) = (
            Vec::with_capacity(n),
            Vec::with_capacity(n),
            Vec::with_capacity(n),
        );
        let (mut vis_arr, mut opa_arr, mut rev_arr, mut emi_arr) = (
            Vec::with_capacity(n),
            Vec::with_capacity(n),
            Vec::with_capacity(n),
            Vec::with_capacity(n),
        );
        for slot in &self.compiled_nodes {
            let nd = &self.scene.nodes[slot.scene_node_idx];
            let ov = self.node_transforms.get(&slot.id);
            let mut pos = ov.and_then(|o| o.position).unwrap_or(nd.position);
            let mut rot = ov.and_then(|o| o.rotation_deg).unwrap_or(nd.rotation_deg);
            let mut scl = ov.and_then(|o| o.scale).unwrap_or(nd.scale);
            if let Some(ev) = nd.explode_vector {
                pos[0] += ev[0] * eff_explode;
                pos[1] += ev[1] * eff_explode;
                pos[2] += ev[2] * eff_explode;
            }
            let mut visible = nd.visible;
            let mut opacity = 1.0f32;
            let mut reveal = nd
                .reveal
                .as_ref()
                .and_then(|rv| rv.get("progress"))
                .and_then(|p| p.as_f64())
                .unwrap_or(1.0)
                .clamp(0.0, 1.0) as f32;
            let mut emissive = 0.0f32;
            if let Some(b) = nd.bindings.as_ref().and_then(|v| v.as_object()) {
                if let Some(vp) = b.get("visible_when_param").and_then(|v| v.as_str()) {
                    let thr = b
                        .get("visible_threshold")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(0.5);
                    if let Some(&val) = self.params.get(vp) {
                        visible = visible && val >= thr;
                    }
                }
                if let Some(ps) = b.get("phase_start_s").and_then(|v| v.as_f64()) {
                    if self.sim_time_s < ps {
                        visible = false;
                    }
                }
                if let Some(pe) = b.get("phase_end_s").and_then(|v| v.as_f64()) {
                    if self.sim_time_s > pe {
                        visible = false;
                    }
                }
                if let Some(sp) = b.get("spin_param").and_then(|v| v.as_str()) {
                    let d = self.params.get(sp).copied().unwrap_or(0.0)
                        * b.get("spin_deg_per_s")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(-240.0)
                        * self.sim_time_s;
                    match b.get("spin_axis").and_then(|v| v.as_str()).unwrap_or("z") {
                        "x" => rot[0] += d,
                        "y" => rot[1] += d,
                        _ => rot[2] += d,
                    }
                }
                if let Some(rp) = b.get("rotate_param").and_then(|v| v.as_str()) {
                    let d = self.params.get(rp).copied().unwrap_or(0.0)
                        * b.get("rotate_scale_deg")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(1.0);
                    match b.get("rotate_axis").and_then(|v| v.as_str()).unwrap_or("y") {
                        "x" => rot[0] += d,
                        "z" => rot[2] += d,
                        _ => rot[1] += d,
                    }
                }
                if let Some(tp) = b.get("translate_param").and_then(|v| v.as_str()) {
                    let d = self.params.get(tp).copied().unwrap_or(0.0)
                        * b.get("translate_scale")
                            .and_then(|v| v.as_f64())
                            .unwrap_or(1.0);
                    match b
                        .get("translate_axis")
                        .and_then(|v| v.as_str())
                        .unwrap_or("x")
                    {
                        "y" => pos[1] += d,
                        "z" => pos[2] += d,
                        _ => pos[0] += d,
                    }
                }
                if let Some(cp) = b.get("compress_param").and_then(|v| v.as_str()) {
                    scl[1] *=
                        1.0 - 0.5 * self.params.get(cp).copied().unwrap_or(0.0).clamp(0.0, 1.0);
                }
                if let Some(op) = b.get("opacity_param").and_then(|v| v.as_str()) {
                    opacity = self.params.get(op).copied().unwrap_or(1.0).clamp(0.0, 1.0) as f32;
                }
                if let Some(rv) = b.get("reveal_param").and_then(|v| v.as_str()) {
                    reveal = self.params.get(rv).copied().unwrap_or(1.0).clamp(0.0, 1.0) as f32;
                }
                if let Some(ep) = b.get("emissive_param").and_then(|v| v.as_str()) {
                    emissive = self.params.get(ep).copied().unwrap_or(0.0).clamp(0.0, 1.0) as f32;
                }
            }
            local_pos.push(pos);
            local_rot.push(rot);
            local_scl.push(scl);
            vis_arr.push(visible);
            opa_arr.push(opacity);
            rev_arr.push(reveal);
            emi_arr.push(emissive);
        }
        for joint in &self.scene.joints {
            match joint.kind.as_str() {
                "revolute" => {
                    if let (Some(tid), Some(pname)) = (
                        joint.target_node_id.as_deref(),
                        joint.angle_param.as_deref(),
                    ) {
                        if let Some(&si) = self.id_to_slot.get(tid) {
                            let v = self.params.get(pname).copied().unwrap_or(0.0)
                                * joint.multiplier.unwrap_or(1.0)
                                + joint.offset_deg.unwrap_or(0.0);
                            let ax = joint.axis.unwrap_or([0.0, 1.0, 0.0]);
                            local_rot[si][0] += ax[0] * v;
                            local_rot[si][1] += ax[1] * v;
                            local_rot[si][2] += ax[2] * v;
                        }
                    }
                }
                "prismatic" => {
                    if let (Some(tid), Some(pname)) = (
                        joint.target_node_id.as_deref(),
                        joint.travel_param.as_deref(),
                    ) {
                        if let Some(&si) = self.id_to_slot.get(tid) {
                            let v = self.params.get(pname).copied().unwrap_or(0.0)
                                * joint.multiplier.unwrap_or(1.0)
                                + joint.offset.unwrap_or(0.0);
                            let ax = joint.axis.unwrap_or([1.0, 0.0, 0.0]);
                            local_pos[si][0] += ax[0] * v;
                            local_pos[si][1] += ax[1] * v;
                            local_pos[si][2] += ax[2] * v;
                        }
                    }
                }
                "gear_couple" => {
                    if let (Some(drv_id), Some(dvn_id)) = (
                        joint.driver_node_id.as_deref(),
                        joint.driven_node_id.as_deref(),
                    ) {
                        if let (Some(&sd), Some(&sv)) =
                            (self.id_to_slot.get(drv_id), self.id_to_slot.get(dvn_id))
                        {
                            let ratio = joint.ratio.unwrap_or(-1.0);
                            let ax = joint.axis.unwrap_or([0.0, 0.0, 1.0]);
                            let d = (local_rot[sd][0] * ax[0]
                                + local_rot[sd][1] * ax[1]
                                + local_rot[sd][2] * ax[2])
                                * ratio;
                            local_rot[sv][0] += ax[0] * d;
                            local_rot[sv][1] += ax[1] * d;
                            local_rot[sv][2] += ax[2] * d;
                        }
                    }
                }
                "explode_group" => {
                    let fac = joint
                        .factor_param
                        .as_deref()
                        .and_then(|p| self.params.get(p).copied())
                        .unwrap_or(eff_explode)
                        .clamp(0.0, 1.0);
                    if fac.abs() > 1e-6 && !joint.target_tags.is_empty() {
                        let sp = joint.step_spacing.unwrap_or(1.5);
                        let dir = joint.direction.unwrap_or([0.0, 1.0, 0.0]);
                        let mode = joint.mode.as_deref().unwrap_or("axial");
                        for (si, slot) in self.compiled_nodes.iter().enumerate() {
                            let nd = &self.scene.nodes[slot.scene_node_idx];
                            if let Some(rank) = joint
                                .target_tags
                                .iter()
                                .position(|t| nd.tags.iter().any(|nt| nt == t))
                            {
                                match mode {
                                    "vertical_floor_lift" => {
                                        local_pos[si][1] += (rank as f64 + 1.0) * sp * fac
                                    }
                                    "radial" => {
                                        let p = local_pos[si];
                                        let l = (p[0] * p[0] + p[2] * p[2]).sqrt().max(1e-4);
                                        local_pos[si][0] += (p[0] / l) * sp * fac;
                                        local_pos[si][2] += (p[2] / l) * sp * fac;
                                    }
                                    _ => {
                                        let m = (rank as f64 + 1.0) * sp * fac;
                                        local_pos[si][0] += dir[0] * m;
                                        local_pos[si][1] += dir[1] * m;
                                        local_pos[si][2] += dir[2] * m;
                                    }
                                }
                            }
                        }
                    }
                }
                "crank_slider" => {
                    let r = joint.crank_radius.unwrap_or(0.5);
                    let l = joint.rod_length.unwrap_or(1.5);
                    let ang = joint
                        .angle_param
                        .as_deref()
                        .and_then(|p| self.params.get(p).copied())
                        .unwrap_or(0.0)
                        * joint.multiplier.unwrap_or(1.0)
                        + joint.offset_deg.unwrap_or(0.0);
                    let org = joint.origin.unwrap_or_else(|| {
                        joint
                            .crank_node_id
                            .as_deref()
                            .and_then(|cid| self.id_to_slot.get(cid))
                            .map(|&s| local_pos[s])
                            .unwrap_or([0.0; 3])
                    });
                    let (px, py, sx, rod_deg) = solve_crank_slider_2d(ang, r, l);
                    if let Some(&sc) = joint
                        .crank_node_id
                        .as_deref()
                        .and_then(|c| self.id_to_slot.get(c))
                    {
                        local_rot[sc][2] = ang;
                    }
                    if let Some(&sr) = joint
                        .rod_node_id
                        .as_deref()
                        .and_then(|c| self.id_to_slot.get(c))
                    {
                        local_pos[sr] = [org[0] + (px + sx) * 0.5, org[1] + py * 0.5, org[2]];
                        local_rot[sr][2] = rod_deg;
                    }
                    if let Some(&ss) = joint
                        .slider_node_id
                        .as_deref()
                        .and_then(|c| self.id_to_slot.get(c))
                    {
                        local_pos[ss] = [org[0] + sx, org[1], org[2]];
                    }
                }
                "ik_2bone" => {
                    if let (Some(&su), Some(&sl)) = (
                        joint
                            .upper_node_id
                            .as_deref()
                            .and_then(|c| self.id_to_slot.get(c)),
                        joint
                            .lower_node_id
                            .as_deref()
                            .and_then(|c| self.id_to_slot.get(c)),
                    ) {
                        let l1 = joint.upper_length.unwrap_or(1.2);
                        let l2 = joint.lower_length.unwrap_or(1.0);
                        let org = joint.origin.unwrap_or(local_pos[su]);
                        let bt =
                            joint
                                .target_pos
                                .unwrap_or([org[0] + l1, org[1] + l2 * 0.5, org[2]]);
                        let tx = joint
                            .target_x_param
                            .as_deref()
                            .and_then(|p| self.params.get(p).copied())
                            .unwrap_or(bt[0]);
                        let ty = joint
                            .target_y_param
                            .as_deref()
                            .and_then(|p| self.params.get(p).copied())
                            .unwrap_or(bt[1]);
                        let is_zy = joint.plane.as_deref() == Some("zy");
                        let (dx, dy) = if is_zy {
                            (tx - org[2], ty - org[1])
                        } else {
                            (tx - org[0], ty - org[1])
                        };
                        let (th1, th2, ex, ey, wx, wy) =
                            solve_ik_2bone_2d(dx, dy, l1, l2, joint.bend_direction.unwrap_or(1.0));
                        let lp = self.compiled_nodes[sl].parent_slot == Some(su);
                        if is_zy {
                            local_pos[su] = org;
                            local_rot[su][0] = -th1;
                            if lp {
                                local_pos[sl] = [0.0, 0.0, l1];
                                local_rot[sl][0] = -(th2 - th1);
                            } else {
                                local_pos[sl] = [org[0], org[1] + ey, org[2] + ex];
                                local_rot[sl][0] = -th2;
                            }
                            if let Some(&se) = joint
                                .effector_node_id
                                .as_deref()
                                .and_then(|c| self.id_to_slot.get(c))
                            {
                                local_pos[se] = [org[0], org[1] + wy, org[2] + wx];
                            }
                        } else {
                            local_pos[su] = org;
                            local_rot[su][2] = th1;
                            if lp {
                                local_pos[sl] = [l1, 0.0, 0.0];
                                local_rot[sl][2] = th2 - th1;
                            } else {
                                local_pos[sl] = [org[0] + ex, org[1] + ey, org[2]];
                                local_rot[sl][2] = th2;
                            }
                            if let Some(&se) = joint
                                .effector_node_id
                                .as_deref()
                                .and_then(|c| self.id_to_slot.get(c))
                            {
                                local_pos[se] = [org[0] + wx, org[1] + wy, org[2]];
                            }
                        }
                    }
                }
                _ => {}
            }
        }
        for (si, slot) in self.compiled_nodes.iter().enumerate() {
            let nd = &self.scene.nodes[slot.scene_node_idx];
            let local_m = compose_mat4_xyz_pivot(
                local_pos[si],
                local_rot[si],
                local_scl[si],
                nd.pivot.unwrap_or([0.0; 3]),
            );
            let world_m = match slot.parent_slot {
                Some(p) => mul_mat4_col_major(&self.world_mats[p], &local_m),
                None => local_m,
            };
            self.world_mats[si] = world_m;
            let rev_axis = nd
                .reveal
                .as_ref()
                .and_then(|rv| rv.get("axis"))
                .and_then(|a| a.as_str());
            let base = si * NODE_SLAB_STRIDE;
            self.node_slab[base..base + 16].copy_from_slice(&world_m);
            self.node_slab[base + 16] = opa_arr[si];
            self.node_slab[base + 17] = rev_arr[si];
            self.node_slab[base + 18] = emi_arr[si];
            self.node_slab[base + 19] = pack_node_flags(vis_arr[si], rev_axis);
        }
    }
    pub fn particle_slab(&self) -> &[f32] {
        self.particles.slab()
    }
    pub fn node_slab(&self) -> &[f32] {
        &self.node_slab
    }
    pub fn node_slot_ids(&self) -> Vec<String> {
        self.compiled_nodes.iter().map(|s| s.id.clone()).collect()
    }
    fn active_shot(&self) -> (Option<String>, Option<String>, Option<String>) {
        for sh in &self.scene.storyboard {
            if self.sim_time_s >= sh.start_s && self.sim_time_s <= sh.end_s {
                return (
                    Some(sh.id.clone()),
                    Some(sh.title.clone()),
                    sh.caption.clone(),
                );
            }
        }
        (None, None, None)
    }
    pub fn snapshot(&self, status: &str) -> EngineFrame {
        let (active_shot_id, active_shot_title, active_shot_caption) = self.active_shot();
        let (network_flows, network_potentials, network_levels) = if self.network.is_empty() {
            (None, None, None)
        } else {
            let (f, p, l) = self.network.snapshot_maps();
            (Some(f), Some(p), Some(l))
        };
        EngineFrame {
            schema_version: "engine-frame-v1".to_string(),
            sim_time_s: self.sim_time_s,
            step_index: self.step_index,
            status: status.to_string(),
            camera_position: self.camera_position,
            camera_target: self.camera_target,
            camera_fov_deg: self.camera_fov_deg,
            params: self.params.clone(),
            node_transforms: self.node_transforms.clone(),
            explode_factor: self.explode_override.unwrap_or(self.explode_factor),
            active_shot_id,
            active_shot_title,
            active_shot_caption,
            particle_active_count: self.particles.active_count(),
            particle_capacity: self.particles.capacity(),
            particle_stride: PARTICLE_STRIDE,
            node_slab_count: self.compiled_nodes.len(),
            node_slab_stride: NODE_SLAB_STRIDE,
            cutaway_offset: self.cutaway_offset,
            cutaway_box_min: self.cutaway_box_min,
            cutaway_box_max: self.cutaway_box_max,
            sun_azimuth_deg: self.sun_azimuth_deg,
            sun_elevation_deg: self.sun_elevation_deg,
            network_flows,
            network_potentials,
            network_levels,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::expr::{eval_expr, validate_expr};

    #[test]
    fn expr_precedence_and_dry_run_match_standard() {
        assert_eq!(eval_expr("-2 ^ 2", &HashMap::new()).unwrap(), -4.0);
        assert_eq!(eval_expr("(-2) ^ 2", &HashMap::new()).unwrap(), 4.0);
        assert!((eval_expr("2 ^ -2", &HashMap::new()).unwrap() - 0.25).abs() < 1e-12);
        assert!(validate_expr("10 / x").is_ok());
    }

    #[test]
    fn manual_pid_and_parser_limits() {
        let mut engine = MotionEngine::from_json(include_str!(
            "../../../../examples/demo_process_network_pid.scene.json"
        ))
        .unwrap();
        engine.set_param_override("lic_valve_op", 0.0);
        for _ in 0..100 {
            assert_eq!(engine.step(0.016).params["lic_valve_op"], 0.0);
        }
        engine.clear_param_override("lic_valve_op");
        assert!(engine.step(0.016).params["lic_valve_op"] > 0.0);
        assert!(validate_expr(&format!("{}1{}", "(".repeat(25), ")".repeat(25))).is_err());
        assert!(validate_expr(&format!("{}1", "-".repeat(150))).is_err());
    }

    #[test]
    fn arch_smoke_parity_with_ts_fallback() {
        let json = include_str!("../../../../examples/demo_arch_thermal_hvac_smoke.scene.json");
        let mut eng = MotionEngine::from_json(json).unwrap();
        eng.set_param_override("smoke_source", 9.0);
        eng.set_param_override("door_angle", 85.0);
        for _ in 0..250 {
            eng.step(0.016);
        }
        let at_250 = eng.snapshot("OK").params["room2_smoke"];
        for _ in 0..100 {
            eng.step(0.016);
        }
        let at_350 = eng.snapshot("OK").params["room2_smoke"];
        println!("RUST_ROOM2_SMOKE_250={at_250} RUST_ROOM2_SMOKE_350={at_350}");
        assert!(at_250 > 0.35);
        assert!(at_350 > 0.5);
    }
}
