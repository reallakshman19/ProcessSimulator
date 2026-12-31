import { validateMesh } from "./shared/mesh.mjs";
import { extractExprIdentifiers, validateMathExpr } from "./exprEval";
import type { SceneIr, ValidationIssue } from "./ir";

const oneOf = (value: unknown, allowed: readonly string[]) => typeof value === "string" && allowed.includes(value);
const eases = ["linear", "step", "smoothstep", "ease_in_cubic", "ease_out_cubic", "ease_in_out_cubic", "spring_damped"];
const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const ruleKinds = new Set(["threshold_hysteresis", "linear_map", "clamp", "sine_wave", "integrator_balance", "expr", "table_1d", "pid"]);
const nodeKinds = new Set(["group", "box", "cylinder", "capsule", "plate", "torus", "tube", "coil",
  "mesh_grid", "fluid_volume", "revolve_profile", "extrude_profile", "imported_mesh", "shared_mesh"]);
const isFin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isVec2 = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isFin);
const isVec3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(isFin);
const isHex = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s);
const isSha256 = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

export function validateSceneIr(raw: unknown): { ok: true; scene: SceneIr } | { ok: false; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  const push = (path: string, message: string) => issues.push({ path, message });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, issues: [{ path: "$", message: "Scene root must be JSON object." }] };
  const s = raw as Record<string, unknown>;
  // Validate containers before traversing them, including nested arrays from untyped imports.
  const records = (list: unknown, path: string) => {
    if (!Array.isArray(list)) { push(path, "Expected an array."); return; }
    list.forEach((row, i) => {
      if (!isRecord(row)) push(path + "[" + i + "]", "Expected a plain record.");
      else if (typeof row.id !== "string" || !row.id.trim()) push(path + "[" + i + "].id", "Required id.");
    });
  };
  for (const key of ["nodes", "params", "rules", "materials", "annotations", "emitters", "colliders", "audio_cues"]) records(s[key], key);
  for (const key of ["scenarios", "joints", "storyboard", "imported_assets"]) if (s[key] !== undefined) records(s[key], key);
  if (!isRecord(s.timeline)) push("timeline", "Missing timeline.");
  else records(s.timeline.tracks, "timeline.tracks");
  if (s.sim_network !== undefined) {
    if (!isRecord(s.sim_network)) push("sim_network", "Invalid network.");
    else {
      records(s.sim_network.compartments, "sim_network.compartments");
      records(s.sim_network.links, "sim_network.links");
    }
  }
  if (issues.length) return { ok: false, issues };
  if (!oneOf(s.provenance, ["USER_AUTHORED", "DEMO_ILLUSTRATIVE_ONLY", "EXTERNAL_REFERENCE"]))
    push("provenance", "Invalid scene provenance.");
  if (!isRecord(s.units) || !oneOf(s.units.length, ["m", "mm", "ft"]) || s.units.time !== "s")
    push("units", "Expected m, mm or ft and seconds.");
  if (!isRecord(s.camera) || !isVec3(s.camera.position) || !isVec3(s.camera.target) ||
      !isFin(s.camera.fov_deg) || s.camera.fov_deg <= 0 || s.camera.fov_deg >= 180 ||
      !oneOf(s.camera.projection, ["perspective", "orthographic"])) push("camera", "Invalid camera.");
  if (!isRecord(s.cutaway) || !isFin(s.cutaway.offset) || typeof s.cutaway.enabled !== "boolean" ||
      typeof s.cutaway.invert !== "boolean" || !oneOf(s.cutaway.axis, ["x", "y", "z"])) push("cutaway", "Invalid cutaway.");
  if (s.schema_version !== "motion-scene-ir-v1") push("schema_version", "Expected 'motion-scene-ir-v1'.");
  for (const k of ["scene_id", "title", "scope_notice"]) if (typeof s[k] !== "string" || !(s[k] as string).trim()) push(k, "Required string.");
  const solver = s.solver as Record<string, unknown> | undefined;
  if (!solver || typeof solver !== "object") push("solver", "Missing solver.");
  else {
    if (typeof solver.loop !== "boolean") push("solver.loop", "Expected boolean.");
    if (!isFin(solver.fixed_dt_s) || solver.fixed_dt_s <= 0 || solver.fixed_dt_s > 0.05) push("solver.fixed_dt_s", "Invalid dt.");
    if (!Number.isInteger(solver.max_substeps) || (solver.max_substeps as number) < 1 || (solver.max_substeps as number) > 32) push("solver.max_substeps", "Must be integer in 1..32.");
    if (!Number.isInteger(solver.particle_capacity) || (solver.particle_capacity as number) < 0 || (solver.particle_capacity as number) > 20000) push("solver.particle_capacity", "Must be integer in 0..20000.");
    if (!Number.isInteger(solver.rng_seed) || (solver.rng_seed as number) < 0) push("solver.rng_seed", "Must be non-negative integer.");
    if (!isFin(solver.duration_s) || solver.duration_s <= 0) push("solver.duration_s", "Invalid duration.");
  }
  const cutaway = s.cutaway as Record<string, unknown> | undefined;
  if (cutaway && typeof cutaway === "object" && cutaway.mode === "box") {
    if (!isVec3(cutaway.box_min) || !isVec3(cutaway.box_max)) push("cutaway", "Box cutaway requires valid box_min and box_max vec3.");
    else if (cutaway.box_min[0] >= cutaway.box_max[0] || cutaway.box_min[1] >= cutaway.box_max[1] || cutaway.box_min[2] >= cutaway.box_max[2]) push("cutaway", "Box cutaway requires box_min < box_max on all axes.");
  }
  const paramIds = new Set<string>();
  if (Array.isArray(s.params)) s.params.forEach((p, i) => {
    const o = p as Record<string, unknown>;
    if (typeof o?.id !== "string" || !o.id) push(`params[${i}].id`, "Missing id.");
    else if (["__proto__", "constructor", "prototype"].includes(o.id)) push("params[" + i + "].id", "Reserved id.");
    else if (paramIds.has(o.id)) push(`params[${i}].id`, "Duplicate param id.");
    else paramIds.add(o.id);
    if (typeof o.label !== "string" || typeof o.unit !== "string" ||
        !oneOf(o.control, ["slider", "toggle", "readonly"]) || !oneOf(o.provenance, ["demo_illustrative", "user_authored", "external_reference"]))
      push("params[" + i + "]", "Invalid parameter metadata.");
    if (!isFin(o?.value) || !isFin(o?.min) || !isFin(o?.max)) push(`params[${i}]`, "Non-finite param number.");
    else if ((o.min as number) > (o.max as number)) push(`params[${i}]`, "min must be <= max.");
  });
  const matIds = new Set<string>();
  if (Array.isArray(s.materials)) s.materials.forEach((m, i) => { const o = m as Record<string, unknown>; if (typeof o?.id === "string") matIds.add(o.id); else push(`materials[${i}].id`, "Missing id."); if (!isHex(o?.color)) push(`materials[${i}].color`, "Invalid hex."); });
  const assetIds = new Set<string>();
  if (Array.isArray(s.imported_assets)) s.imported_assets.forEach((a, i) => { const o = a as Record<string, unknown>; if (typeof o?.id === "string") assetIds.add(o.id); if (!isSha256(o?.source_sha256)) push(`imported_assets[${i}].source_sha256`, "Invalid sha256."); });
  const nodeIds = new Set<string>(), parentMap = new Map<string, string | null>();
  if (Array.isArray(s.nodes)) {
    s.nodes.forEach((n, i) => {
      const o = n as Record<string, unknown>;
      if (typeof o?.id !== "string") { push(`nodes[${i}].id`, "Missing id."); return; }
      if (nodeIds.has(o.id)) push(`nodes[${i}].id`, "Duplicate id.");
      nodeIds.add(o.id); parentMap.set(o.id, typeof o.parent_id === "string" ? o.parent_id : null);
      if (typeof o.name !== "string" || typeof o.visible !== "boolean" ||
          (o.parent_id != null && typeof o.parent_id !== "string")) push("nodes[" + i + "]", "Invalid node metadata.");
      if (typeof o.kind !== "string" || !nodeKinds.has(o.kind)) push("nodes[" + i + "].kind", "Unknown node kind.");
      if (o.geom !== undefined) {
        const path = "nodes[" + i + "].geom";
        if (!isRecord(o.geom)) push(path, "Invalid geometry.");
        else {
          const g = o.geom;
          for (const k of ["width", "height", "depth", "length", "max_height", "radius", "tube", "radius_top", "radius_bottom"]) {
            const v = g[k];
            if (v !== undefined && (!isFin(v) || (k === "radius_top" || k === "radius_bottom" ? v < 0 : v <= 0)))
              push(path + "." + k, "Invalid dimension.");
          }
          if (g.size !== undefined && (!isVec3(g.size) || g.size.some(v => v <= 0))) push(path + ".size", "Expected positive size.");
        }
      }
      if (!isVec3(o.position) || !isVec3(o.rotation_deg) || !isVec3(o.scale)) push(`nodes[${i}]`, "Invalid transform vec3.");
      if (o.pivot !== undefined && !isVec3(o.pivot)) push(`nodes[${i}].pivot`, "Invalid pivot vec3.");
      if (typeof o.material_id === "string" && !matIds.has(o.material_id)) push(`nodes[${i}].material_id`, `Unknown material '${o.material_id}'.`);
      if (o.kind === "revolve_profile" && o.geom && typeof o.geom === "object") { const pr = (o.geom as Record<string, unknown>).profile; if (!Array.isArray(pr) || pr.length < 2 || !pr.every(isVec2)) push(`nodes[${i}].geom.profile`, "Need >= 2 [r,y] points."); }
      if (o.kind === "extrude_profile" && o.geom && typeof o.geom === "object") { const sh = (o.geom as Record<string, unknown>).shape; if (!Array.isArray(sh) || sh.length < 3 || !sh.every(isVec2)) push(`nodes[${i}].geom.shape`, "Need >= 3 [x,y] points."); }
      if (o.kind === "shared_mesh") {
        try { validateMesh(o.geom); }
        catch (error) { push(`nodes[${i}].geom`, String(error)); }
      }
      if (o.kind === "imported_mesh" && (typeof o.asset_id !== "string" || !assetIds.has(o.asset_id))) push(`nodes[${i}].asset_id`, "Unknown asset_id.");
    });
    for (const id of nodeIds) {
      const seen = new Set<string>([id]); let cur = parentMap.get(id) ?? null;
      while (cur !== null) { if (!nodeIds.has(cur) || seen.has(cur)) { push(`nodes.${id}.parent_id`, "Invalid/circular parent."); break; } seen.add(cur); cur = parentMap.get(cur) ?? null; }
    }
  }
  if (Array.isArray(s.rules)) s.rules.forEach((r, i) => {
    const o = r as Record<string, unknown>;
    if (typeof o.kind !== "string" || !ruleKinds.has(o.kind)) push("rules[" + i + "].kind", "Unknown rule kind.");
    for (const key of ["gain", "bias", "amplitude", "frequency_hz", "in_min", "in_max", "out_min", "out_max"]) {
      if (o[key] !== undefined && !isFin(o[key])) push("rules[" + i + "]." + key, "Expected finite number.");
    }
    if (o.kind === "pid" || o.kind === "clamp") {
      const param = o.kind === "pid" ? (raw as SceneIr).params.find(p => p.id === o.output_param) : undefined;
      const lo = o.out_min ?? param?.min ?? 0, hi = o.out_max ?? param?.max ?? 1;
      if (isFin(lo) && isFin(hi) && lo > hi) push("rules[" + i + "]", "Reversed output bounds.");
    }
    if (typeof o.output_param !== "string" || !paramIds.has(o.output_param)) push(`rules[${i}].output_param`, `Unknown param '${String(o.output_param)}'.`);
    if (o.kind === "expr") {
      if (typeof o.expression !== "string" || !o.expression.trim()) push(`rules[${i}].expression`, "Missing expr.");
      else {
        const c = validateMathExpr(o.expression);
        if (!c.ok) push(`rules[${i}].expression`, c.error);
        else for (const ident of extractExprIdentifiers(o.expression)) if (!paramIds.has(ident)) push(`rules[${i}].expression`, `Unknown param '${ident}'.`);
      }
    }
    if (o.kind === "table_1d") { const pts = o.points; if (!Array.isArray(pts) || pts.length < 2 || !pts.every(isVec2)) push(`rules[${i}].points`, "Need >= 2 points."); else { let px = -Infinity; pts.forEach((pt, k) => { if (pt[0] <= px) push(`rules[${i}].points[${k}]`, "X must increase."); px = pt[0]; }); } }
    if (o.kind === "threshold_hysteresis") {
      if (!isFin(o.set_high) || !isFin(o.reset_low) || (o.reset_low as number) >= (o.set_high as number)) push(`rules[${i}]`, "threshold_hysteresis requires reset_low < set_high.");
      if (o.open_time_s !== undefined && (!isFin(o.open_time_s) || (o.open_time_s as number) <= 0)) push(`rules[${i}].open_time_s`, "Must be > 0.");
      if (o.close_time_s !== undefined && (!isFin(o.close_time_s) || (o.close_time_s as number) <= 0)) push(`rules[${i}].close_time_s`, "Must be > 0.");
    }
    if (o.kind === "pid") {
      if (typeof o.input_param !== "string" || !paramIds.has(o.input_param)) push(`rules[${i}].input_param`, "PID requires valid input_param (PV).");
      if (typeof o.setpoint_param === "string" && !paramIds.has(o.setpoint_param)) push(`rules[${i}].setpoint_param`, "Unknown PID setpoint_param.");
      for (const k of ["kp", "ki", "kd", "bias", "setpoint", "out_min", "out_max"] as const) {
        if (o[k] !== undefined && !isFin(o[k])) push(`rules[${i}].${k}`, `PID ${k} must be finite.`);
      }
      if (isFin(o.out_min) && isFin(o.out_max) && (o.out_min as number) > (o.out_max as number)) push(`rules[${i}]`, "PID out_min must be <= out_max.");
    }
  });
  const scene = raw as SceneIr;
  scene.materials.forEach((m, i) => {
    if (typeof m.preset !== "string" || ![m.metalness, m.roughness, m.opacity].every(isFin)) push("materials[" + i + "]", "Invalid material.");
  });
  scene.audio_cues.forEach((cue, i) => {
    if (!oneOf(cue.kind, ["noise_rumble", "noise_hiss", "tone_alarm"]) || typeof cue.param_id !== "string" ||
        ![cue.min_val, cue.max_val, cue.gain].every(isFin)) push("audio_cues[" + i + "]", "Invalid audio cue.");
  });
  scene.storyboard?.forEach((shot, i) => {
    if (!isVec3(shot.camera_position) || !isVec3(shot.camera_target) || !oneOf(shot.ease, eases) ||
        typeof shot.title !== "string" || ![shot.start_s, shot.end_s, shot.fov_deg].every(isFin))
      push("storyboard[" + i + "]", "Invalid shot.");
  });
  scene.emitters.forEach((e, i) => {
    if (!isHex(e.color) || ![e.origin, e.direction, e.gravity].every(isVec3) || (e.jitter !== undefined && !isVec3(e.jitter)) ||
        ![e.rate_per_s, e.speed_min, e.speed_max, e.life_s, e.size, e.spread_deg, e.drag, e.phase_id].every(isFin) ||
        e.rate_per_s < 0 || e.life_s <= 0) push("emitters[" + i + "]", "Invalid particle emitter.");
  });
  scene.colliders.forEach((c, i) => {
    if (!oneOf(c.kind, ["box_bounce", "baffle_deflect", "cylinder_contain", "kill_outside", "floor_plane"]) ||
        !isVec3(c.center) || !isVec3(c.half_extents) || !isFin(c.restitution)) push("colliders[" + i + "]", "Invalid collider.");
  });
  scene.annotations.forEach((ann, i) => {
    if (!oneOf(ann.kind, ["label", "badge", "gauge", "pid_link", "flow_arrow"]) ||
        !isVec3(ann.anchor) || (ann.anchor_end !== undefined && !isVec3(ann.anchor_end))) push("annotations[" + i + "]", "Invalid anchor.");
  });
  scene.scenarios?.forEach((sc, i) => {
    if (typeof sc.label !== "string") push("scenarios[" + i + "].label", "Missing scenario label.");
    if (sc.param_overrides !== undefined && (!isRecord(sc.param_overrides) ||
        Object.entries(sc.param_overrides).some(([key, v]) => !paramIds.has(key) || !isFin(v))))
      push("scenarios[" + i + "].param_overrides", "Expected finite overrides for declared parameters.");
  });
  if (s.sim_network && typeof s.sim_network === "object") {
    const net = s.sim_network as Record<string, unknown>;
    const compIds = new Set<string>();
    if (Array.isArray(net.compartments)) {
      net.compartments.forEach((c, i) => {
        const o = c as Record<string, unknown>;
        if (typeof o?.id !== "string" || !o.id.trim()) push(`sim_network.compartments[${i}].id`, "Missing compartment id.");
        else if (compIds.has(o.id)) push(`sim_network.compartments[${i}].id`, "Duplicate compartment id.");
        else compIds.add(o.id);
        const path = "sim_network.compartments[" + i + "]";
        if (!isFin(o.initial_inventory) || o.initial_inventory < 0 || (isFin(o.capacity) && o.initial_inventory > o.capacity))
          push(path + ".initial_inventory", "Expected inventory within capacity.");
        for (const k of ["potential_min", "potential_max", "gamma", "source_rate", "source_gain"]) {
          if (o[k] !== undefined && !isFin(o[k])) push(path + "." + k, "Expected finite number.");
        }
        for (const k of ["scalars", "scalar_sources"]) {
          const map = o[k];
          if (map !== undefined && (!isRecord(map) || !Object.values(map).every(isFin))) push(path + "." + k, "Invalid scalar values.");
        }
        if (!isFin(o?.capacity) || (o.capacity as number) <= 0) push(`sim_network.compartments[${i}].capacity`, "Capacity must be > 0.");
      });
    }
    if (Array.isArray(net.links)) {
      const linkIds = new Set<string>();
      net.links.forEach((l, i) => {
        const o = l as Record<string, unknown>;
        const path = "sim_network.links[" + i + "]";
        if (typeof o.id !== "string" || !o.id.trim() || linkIds.has(o.id)) push(path + ".id", "Missing or duplicate link id.");
        else linkIds.add(o.id);
        if (o.kind !== undefined && o.kind !== "flow" && o.kind !== "heat_transfer") push(path + ".kind", "Unknown link kind.");
        for (const k of ["delay_s", "exponent", "opening_scale", "boost_gain", "elevation_delta", "gravity_coeff", "relief_threshold"]) {
          if (o[k] !== undefined && !isFin(o[k])) push(path + "." + k, "Expected finite number.");
        }
        if (typeof o?.from_compartment !== "string" || !compIds.has(o.from_compartment)) push(`sim_network.links[${i}].from_compartment`, "Unknown from_compartment.");
        if (typeof o?.to_compartment !== "string" || !compIds.has(o.to_compartment)) push(`sim_network.links[${i}].to_compartment`, "Unknown to_compartment.");
        if (!isFin(o?.conductance) || (o.conductance as number) < 0) push(`sim_network.links[${i}].conductance`, "Conductance must be >= 0.");
      });
    }
  }
  if (Array.isArray(s.joints)) s.joints.forEach((j, i) => {
    const o = j as Record<string, unknown>;
    if (o.kind === "revolute" || o.kind === "prismatic") {
      if (typeof o.target_node_id !== "string" || !nodeIds.has(o.target_node_id)) push(`joints[${i}].target_node_id`, "Unknown target_node_id.");
      if (!isVec3(o.axis)) push(`joints[${i}].axis`, "Invalid joint axis vec3.");
    } else if (o.kind === "gear_couple") {
      if (typeof o.driver_node_id !== "string" || !nodeIds.has(o.driver_node_id)) push(`joints[${i}].driver_node_id`, "Unknown driver_node_id.");
      if (typeof o.driven_node_id !== "string" || !nodeIds.has(o.driven_node_id)) push(`joints[${i}].driven_node_id`, "Unknown driven_node_id.");
    } else if (o.kind === "explode_group") {
      if (!Array.isArray(o.target_tags) || !o.target_tags.length) push(`joints[${i}].target_tags`, "Requires >= 1 tag.");
    } else if (o.kind === "crank_slider") {
      const r = o.crank_radius, l = o.rod_length;
      if (!isFin(r) || r <= 0 || !isFin(l) || l <= r) push(`joints[${i}]`, "crank_slider requires rod_length > crank_radius > 0.");
      for (const k of ["crank_node_id", "rod_node_id", "slider_node_id"] as const) {
        if (o[k] !== undefined && (typeof o[k] !== "string" || !nodeIds.has(o[k] as string))) push(`joints[${i}].${k}`, `Unknown ${k}.`);
      }
    } else if (o.kind === "ik_2bone") {
      if (typeof o.upper_node_id !== "string" || !nodeIds.has(o.upper_node_id)) push(`joints[${i}].upper_node_id`, "Unknown upper_node_id.");
      if (typeof o.lower_node_id !== "string" || !nodeIds.has(o.lower_node_id)) push(`joints[${i}].lower_node_id`, "Unknown lower_node_id.");
      if (o.effector_node_id !== undefined && (typeof o.effector_node_id !== "string" || !nodeIds.has(o.effector_node_id))) push(`joints[${i}].effector_node_id`, "Unknown effector_node_id.");
      if (!isFin(o.upper_length) || o.upper_length <= 0 || !isFin(o.lower_length) || o.lower_length <= 0) push(`joints[${i}]`, "ik_2bone requires positive upper_length and lower_length.");
    } else {
      push(`joints[${i}].kind`, `Unknown joint kind '${String(o.kind)}'.`);
    }
  });
  const tracks = (s.timeline as { tracks?: unknown } | undefined)?.tracks;
  if (Array.isArray(tracks)) tracks.forEach((tr, i) => {
    const o = tr as Record<string, unknown>;
    if (typeof o.target !== "string" || !o.target || (o.value_type !== "scalar" && o.value_type !== "vec3"))
      push("timeline.tracks[" + i + "]", "Invalid track.");
    if (!Array.isArray(o.keyframes) || o.keyframes.length === 0) { push(`timeline.tracks[${i}].keyframes`, "Track must contain >= 1 keyframe."); return; }
    if ((o.target === "assembly.explode" || o.target === "cutaway.offset" || o.target === "lighting.sun_azimuth_deg" || o.target === "lighting.sun_elevation_deg") && o.value_type !== "scalar") push(`timeline.tracks[${i}].value_type`, `${String(o.target)} requires scalar.`);
    if ((o.target === "cutaway.box_min" || o.target === "cutaway.box_max") && o.value_type !== "vec3") push(`timeline.tracks[${i}].value_type`, `${String(o.target)} requires vec3.`);
    if (typeof o.target === "string" && o.target.startsWith("node.")) {
      const parts = o.target.slice(5).split(".");
      if (parts.length !== 2 || !["position", "rotation_deg", "scale"].includes(parts[1])) push(`timeline.tracks[${i}].target`, "Invalid node track target.");
      else if (!nodeIds.has(parts[0])) push(`timeline.tracks[${i}].target`, `Unknown node '${parts[0]}'.`);
      else if (o.value_type !== "vec3") push(`timeline.tracks[${i}].value_type`, "Node transform track requires vec3.");
    }
    let prevT = -1;
    o.keyframes.forEach((kf, k) => {
      if (!isRecord(kf)) { push("timeline.tracks[" + i + "].keyframes[" + k + "]", "Invalid keyframe."); return; }
      const ko = kf;
      if (!oneOf(ko.ease, eases)) push("timeline.tracks[" + i + "].keyframes[" + k + "].ease", "Unsupported easing.");
      if (!isFin(ko?.t) || (ko.t as number) < 0 || (ko.t as number) <= prevT) push(`timeline.tracks[${i}].keyframes[${k}].t`, "Keyframe times must be finite, >= 0, strictly increasing.");
      else prevT = ko.t as number;
      if (o.value_type === "scalar" && !isFin(ko?.v)) push(`timeline.tracks[${i}].keyframes[${k}].v`, "Expected finite scalar.");
      else if (o.value_type === "vec3" && !isVec3(ko?.v)) push(`timeline.tracks[${i}].keyframes[${k}].v`, "Expected finite vec3.");
    });
  });
  return issues.length === 0 ? { ok: true, scene: raw as SceneIr } : { ok: false, issues };
}
