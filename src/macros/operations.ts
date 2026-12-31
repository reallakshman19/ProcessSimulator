import type {
  AnnotationSpec,
  AudioCueSpec,
  ColliderSpec,
  CutawaySpec,
  DomainPackId,
  EaseKind,
  EmitterSpec,
  KeyframeSpec,
  KinematicJointSpec,
  LightingSpec,
  MaterialSpec,
  NodeBindingsSpec,
  NodeSpec,
  ParamSpec,
  ProvenanceLevel,
  RuleSpec,
  SceneIr,
  SimCompartmentSpec,
  SimFlowLinkSpec,
  SimScenarioSpec,
  StoryboardShotSpec,
  TrackSpec,
  Vec3,
} from "../contracts/ir";
import { compileStoryboardToTracks } from "../camera/storyboardPresets";
import { validateSceneIr } from "../contracts/validate";
import type { ImportDiagnostic } from "../import/types";
import type { ResolvedSocket } from "./geom/types";

export type MacroPatchOperation =
  | { op: "set_scene_meta"; scene_id?: string; title?: string; description?: string; scope_notice?: string; provenance?: ProvenanceLevel; domain_packs?: DomainPackId[]; units?: { length?: "m" | "mm" | "ft"; time?: "s" } }
  | { op: "set_solver"; patch: Partial<SceneIr["solver"]> }
  | { op: "set_camera"; patch: Partial<SceneIr["camera"]> & { mode?: "orbit" | "authored" } }
  | { op: "set_cutaway"; patch: Partial<CutawaySpec> }
  | { op: "set_lighting"; patch: Partial<LightingSpec> }
  | { op: "upsert_param"; param: ParamSpec }
  | { op: "delete_param"; id: string }
  | { op: "upsert_rule"; rule: RuleSpec }
  | { op: "delete_rule"; id: string }
  | { op: "upsert_material"; material: MaterialSpec }
  | { op: "delete_material"; id: string }
  | { op: "upsert_node"; node: NodeSpec }
  | { op: "patch_node"; id: string; patch?: Partial<NodeSpec>; geom_patch?: Record<string, unknown>; bindings_patch?: Partial<NodeBindingsSpec> }
  | { op: "rename_node"; id: string; new_id: string }
  | { op: "delete_node"; id: string }
  | { op: "upsert_annotation"; annotation: AnnotationSpec & { anchor_socket?: string; anchor_part?: string } }
  | { op: "delete_annotation"; id: string }
  | { op: "upsert_joint"; joint: KinematicJointSpec }
  | { op: "delete_joint"; id: string }
  | { op: "upsert_compartment"; compartment: SimCompartmentSpec }
  | { op: "delete_compartment"; id: string }
  | { op: "upsert_flow_link"; link: SimFlowLinkSpec }
  | { op: "delete_flow_link"; id: string }
  | { op: "upsert_scenario"; scenario: SimScenarioSpec }
  | { op: "delete_scenario"; id: string }
  | { op: "upsert_emitter"; emitter: EmitterSpec & { origin_socket?: string; origin_part?: string } }
  | { op: "delete_emitter"; id: string }
  | { op: "upsert_collider"; collider: ColliderSpec & { center_socket?: string; center_part?: string } }
  | { op: "delete_collider"; id: string }
  | { op: "upsert_audio_cue"; audio_cue: AudioCueSpec }
  | { op: "delete_audio_cue"; id: string }
  | { op: "upsert_storyboard_shot"; shot: StoryboardShotSpec }
  | { op: "delete_storyboard_shot"; id: string }
  | { op: "sync_storyboard" }
  | { op: "upsert_track"; track: TrackSpec }
  | { op: "delete_track"; id_or_target: string }
  | { op: "upsert_keyframe"; target: string; old_target?: string; replace_t?: number; value_type?: "scalar" | "vec3"; t: number; v: number | Vec3; ease?: EaseKind }
  | { op: "delete_keyframe"; target: string; t: number }
  | { op: "shift_keyframes"; target?: string; target_prefix?: string; delta_t?: number; delta_v?: number | Vec3 }
  | { op: "batch_shift_nodes"; ids?: string[]; tag?: string; delta_position?: Vec3; delta_rotation_deg?: Vec3 }
  | { op: "patch_macro_instance"; kind: "geom" | "sim"; id: string; inputs?: Record<string, number | boolean | string>; name?: string; pos_mm?: Vec3; rot_deg?: Vec3 }
  | { op: "upsert_socket_route"; route: Record<string, unknown> }
  | { op: "delete_socket_route"; line_no: string };

export interface MacroOperationsDocV1 {
  schema_version: "macro-operations-v1";
  title?: string;
  operations: MacroPatchOperation[];
}

export interface MacroOpResolveContext {
  sockets?: Record<string, ResolvedSocket>;
  nodeIdByPartFqn?: Record<string, string>;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export function resolveNodeIdRef(ref: string, nodes: NodeSpec[], nodeIdByPartFqn: Record<string, string> = {}): string {
  if (nodeIdByPartFqn[ref]) return nodeIdByPartFqn[ref];
  if (nodes.some((n) => n.id === ref)) return ref;
  return ref;
}

export function resolveTimelineTarget(target: string, nodes: NodeSpec[], nodeIdByPartFqn: Record<string, string> = {}): string {
  if (!target.startsWith("node.")) return target;
  const parts = target.slice(5).split(".");
  if (parts.length < 2) return target;
  const field = parts[parts.length - 1];
  const nodeRef = parts.slice(0, -1).join(".");
  const resolved = resolveNodeIdRef(nodeRef, nodes, nodeIdByPartFqn);
  return `node.${resolved}.${field}`;
}

export function resolveJointRefs<T extends Record<string, unknown>>(joint: T, nodes: NodeSpec[], nodeIdByPartFqn: Record<string, string> = {}): T {
  const out = { ...joint };
  for (const key of [
    "target_node_id",
    "driver_node_id",
    "driven_node_id",
    "crank_node_id",
    "rod_node_id",
    "slider_node_id",
    "upper_node_id",
    "lower_node_id",
    "effector_node_id",
  ]) {
    if (typeof out[key] === "string") {
      (out as Record<string, unknown>)[key] = resolveNodeIdRef(out[key] as string, nodes, nodeIdByPartFqn);
    }
  }
  return out;
}

function upsertById<T extends { id: string }>(arr: T[], item: T): void {
  const idx = arr.findIndex((x) => x.id === item.id);
  if (idx >= 0) arr[idx] = clone(item);
  else arr.push(clone(item));
}

export function renameNodeIdInScene(d: SceneIr, oldId: string, newIdRaw: string): { ok: true } | { ok: false; error: string } {
  const newId = newIdRaw.trim();
  if (!newId) return { ok: false, error: "New node ID cannot be empty." };
  if (oldId === newId) return { ok: true };
  if (d.nodes.some((n) => n.id === newId)) return { ok: false, error: `Node ID '${newId}' already exists.` };
  const targetNode = d.nodes.find((n) => n.id === oldId);
  if (!targetNode) return { ok: false, error: `Node '${oldId}' not found.` };
  targetNode.id = newId;
  for (const n of d.nodes) {
    if (n.parent_id === oldId) n.parent_id = newId;
  }
  for (const tr of d.timeline.tracks) {
    if (tr.target.startsWith(`node.${oldId}.`)) {
      tr.target = `node.${newId}.${tr.target.slice(5 + oldId.length + 1)}`;
    }
  }
  for (const j of d.joints ?? []) {
    const jo = j as unknown as Record<string, unknown>;
    for (const k of ["target_node_id", "driver_node_id", "driven_node_id", "crank_node_id", "rod_node_id", "slider_node_id", "upper_node_id", "lower_node_id", "effector_node_id"]) {
      if (jo[k] === oldId) jo[k] = newId;
    }
  }
  return { ok: true };
}

export function applySingleMacroOperation(
  d: SceneIr,
  op: MacroPatchOperation,
  ctx: MacroOpResolveContext = {}
): { ok: true } | { ok: false; code: string; message: string } {
  const sockets = ctx.sockets ?? {};
  const partMap = ctx.nodeIdByPartFqn ?? {};

  if (!op || typeof op.op !== "string") return { ok: false, code: "OP_INVALID", message: "Expected an operation." };
  switch (op.op) {
    case "set_scene_meta": {
      if (op.scene_id !== undefined) d.scene_id = op.scene_id;
      if (op.title !== undefined) d.title = op.title;
      if (op.description !== undefined) d.description = op.description;
      if (op.scope_notice !== undefined) d.scope_notice = op.scope_notice;
      if (op.provenance !== undefined) d.provenance = op.provenance;
      if (op.domain_packs !== undefined) d.domain_packs = [...op.domain_packs];
      if (op.units) d.units = { ...d.units, ...op.units };
      return { ok: true };
    }
    case "set_solver": {
      d.solver = { ...d.solver, ...op.patch };
      return { ok: true };
    }
    case "set_camera": {
      const { mode: _mode, ...camPatch } = op.patch;
      d.camera = { ...d.camera, ...camPatch };
      return { ok: true };
    }
    case "set_cutaway": {
      d.cutaway = { ...d.cutaway, ...op.patch };
      return { ok: true };
    }
    case "set_lighting": {
      d.lighting = { ...(d.lighting ?? {}), ...op.patch };
      return { ok: true };
    }
    case "upsert_param": {
      upsertById(d.params, op.param);
      return { ok: true };
    }
    case "delete_param": {
      d.params = d.params.filter((p) => p.id !== op.id);
      return { ok: true };
    }
    case "upsert_rule": {
      upsertById(d.rules, op.rule);
      return { ok: true };
    }
    case "delete_rule": {
      d.rules = d.rules.filter((r) => r.id !== op.id);
      return { ok: true };
    }
    case "upsert_material": {
      upsertById(d.materials, op.material);
      return { ok: true };
    }
    case "delete_material": {
      if (d.nodes.some((n) => n.material_id === op.id)) {
        return { ok: false, code: "OP_MATERIAL_IN_USE", message: `Material '${op.id}' is still assigned to a node.` };
      }
      d.materials = d.materials.filter((m) => m.id !== op.id);
      return { ok: true };
    }
    case "upsert_node": {
      const next = clone(op.node);
      if (next.parent_id) next.parent_id = resolveNodeIdRef(next.parent_id, d.nodes, partMap);
      upsertById(d.nodes, next);
      return { ok: true };
    }
    case "patch_node": {
      const nid = resolveNodeIdRef(op.id, d.nodes, partMap);
      const node = d.nodes.find((n) => n.id === nid);
      if (!node) return { ok: false, code: "OP_UNKNOWN_NODE", message: `Node '${op.id}' not found.` };
      if (op.patch) {
        const p = clone(op.patch);
        if (typeof p.parent_id === "string") p.parent_id = resolveNodeIdRef(p.parent_id, d.nodes, partMap);
        Object.assign(node, p);
      }
      if (op.geom_patch) node.geom = { ...(node.geom ?? {}), ...clone(op.geom_patch) };
      if (op.bindings_patch) node.bindings = { ...(node.bindings ?? {}), ...clone(op.bindings_patch) };
      return { ok: true };
    }
    case "rename_node": {
      const nid = resolveNodeIdRef(op.id, d.nodes, partMap);
      const res = renameNodeIdInScene(d, nid, op.new_id);
      return res.ok ? { ok: true } : { ok: false, code: "OP_RENAME_NODE_ERR", message: res.error };
    }
    case "delete_node": {
      const nid = resolveNodeIdRef(op.id, d.nodes, partMap);
      d.nodes = d.nodes.filter((n) => n.id !== nid);
      for (const n of d.nodes) if (n.parent_id === nid) n.parent_id = null;
      d.timeline.tracks = d.timeline.tracks.filter((t) => !t.target.startsWith(`node.${nid}.`));
      return { ok: true };
    }
    case "upsert_annotation": {
      const next: AnnotationSpec & { anchor_socket?: string; anchor_part?: string } = clone(op.annotation);
      if (next.anchor_socket && sockets[next.anchor_socket]) {
        next.anchor = [...sockets[next.anchor_socket].posScene];
      } else if (next.anchor_part) {
        const nid = resolveNodeIdRef(next.anchor_part, d.nodes, partMap);
        const nd = d.nodes.find((n) => n.id === nid);
        if (nd) next.anchor = [...nd.position];
      }
      delete next.anchor_socket;
      delete next.anchor_part;
      upsertById(d.annotations, next);
      return { ok: true };
    }
    case "delete_annotation": {
      d.annotations = d.annotations.filter((a) => a.id !== op.id);
      return { ok: true };
    }
    case "upsert_joint": {
      d.joints = d.joints ?? [];
      const resolved = resolveJointRefs(clone(op.joint) as unknown as Record<string, unknown>, d.nodes, partMap) as unknown as KinematicJointSpec;
      upsertById(d.joints, resolved);
      return { ok: true };
    }
    case "delete_joint": {
      d.joints = (d.joints ?? []).filter((j) => j.id !== op.id);
      return { ok: true };
    }
    case "upsert_compartment": {
      d.sim_network = d.sim_network ?? { compartments: [], links: [] };
      upsertById(d.sim_network.compartments, op.compartment);
      return { ok: true };
    }
    case "delete_compartment": {
      if (d.sim_network) {
        d.sim_network.compartments = d.sim_network.compartments.filter((c) => c.id !== op.id);
        d.sim_network.links = d.sim_network.links.filter((l) => l.from_compartment !== op.id && l.to_compartment !== op.id);
      }
      return { ok: true };
    }
    case "upsert_flow_link": {
      d.sim_network = d.sim_network ?? { compartments: [], links: [] };
      upsertById(d.sim_network.links, op.link);
      return { ok: true };
    }
    case "delete_flow_link": {
      if (d.sim_network) d.sim_network.links = d.sim_network.links.filter((l) => l.id !== op.id);
      return { ok: true };
    }
    case "upsert_scenario": {
      d.scenarios = d.scenarios ?? [];
      upsertById(d.scenarios, op.scenario);
      return { ok: true };
    }
    case "delete_scenario": {
      d.scenarios = (d.scenarios ?? []).filter((s) => s.id !== op.id);
      return { ok: true };
    }
    case "upsert_emitter": {
      const em: EmitterSpec & { origin_socket?: string; origin_part?: string } = clone(op.emitter);
      if (em.origin_socket && sockets[em.origin_socket]) {
        em.origin = [...sockets[em.origin_socket].posScene];
      } else if (em.origin_part) {
        const nid = resolveNodeIdRef(em.origin_part, d.nodes, partMap);
        const nd = d.nodes.find((n) => n.id === nid);
        if (nd) em.origin = [...nd.position];
      }
      delete em.origin_socket;
      delete em.origin_part;
      upsertById(d.emitters, em);
      return { ok: true };
    }
    case "delete_emitter": {
      d.emitters = d.emitters.filter((e) => e.id !== op.id);
      return { ok: true };
    }
    case "upsert_collider": {
      const col: ColliderSpec & { center_socket?: string; center_part?: string } = clone(op.collider);
      if (col.center_socket && sockets[col.center_socket]) {
        col.center = [...sockets[col.center_socket].posScene];
      } else if (col.center_part) {
        const nid = resolveNodeIdRef(col.center_part, d.nodes, partMap);
        const nd = d.nodes.find((n) => n.id === nid);
        if (nd) col.center = [...nd.position];
      }
      delete col.center_socket;
      delete col.center_part;
      upsertById(d.colliders, col);
      return { ok: true };
    }
    case "delete_collider": {
      d.colliders = d.colliders.filter((c) => c.id !== op.id);
      return { ok: true };
    }
    case "upsert_audio_cue": {
      upsertById(d.audio_cues, op.audio_cue);
      return { ok: true };
    }
    case "delete_audio_cue": {
      d.audio_cues = d.audio_cues.filter((a) => a.id !== op.id);
      return { ok: true };
    }
    case "upsert_storyboard_shot": {
      d.storyboard = d.storyboard ?? [];
      upsertById(d.storyboard, op.shot);
      const compiled = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop);
      d.timeline.tracks = compiled.tracks;
      if (d.storyboard.length > 0) d.solver.duration_s = Math.max(d.solver.duration_s, compiled.maxDuration);
      return { ok: true };
    }
    case "delete_storyboard_shot": {
      d.storyboard = (d.storyboard ?? []).filter((s) => s.id !== op.id);
      const compiled = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop);
      d.timeline.tracks = compiled.tracks;
      return { ok: true };
    }
    case "sync_storyboard": {
      if (d.storyboard?.length) {
        const compiled = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop);
        d.timeline.tracks = compiled.tracks;
        d.solver.duration_s = Math.max(d.solver.duration_s, compiled.maxDuration);
      }
      return { ok: true };
    }
    case "upsert_track": {
      const tr = clone(op.track);
      tr.target = resolveTimelineTarget(tr.target, d.nodes, partMap);
      tr.keyframes.sort((a, b) => a.t - b.t);
      upsertById(d.timeline.tracks, tr);
      return { ok: true };
    }
    case "delete_track": {
      const rt = resolveTimelineTarget(op.id_or_target, d.nodes, partMap);
      d.timeline.tracks = d.timeline.tracks.filter((t) => t.id !== op.id_or_target && t.target !== op.id_or_target && t.target !== rt);
      return { ok: true };
    }
    case "upsert_keyframe": {
      const tgt = resolveTimelineTarget(op.target, d.nodes, partMap);
      const oldTgt = op.old_target ? resolveTimelineTarget(op.old_target, d.nodes, partMap) : undefined;
      if (oldTgt && oldTgt !== tgt) {
        const srcTr = d.timeline.tracks.find((x) => x.target === oldTgt || x.id === op.old_target);
        if (srcTr) {
          const rmT = op.replace_t ?? op.t;
          srcTr.keyframes = srcTr.keyframes.filter((k) => Math.abs(k.t - rmT) >= 0.015);
          if (srcTr.keyframes.length === 0) d.timeline.tracks = d.timeline.tracks.filter((x) => x.id !== srcTr.id);
        }
      }
      let tr = d.timeline.tracks.find((x) => x.target === tgt);
      if (!tr) {
        const vt: "scalar" | "vec3" = op.value_type ?? (Array.isArray(op.v) ? "vec3" : "scalar");
        tr = { id: `tr_${d.timeline.tracks.length + 1}_${tgt.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 20)}`, target: tgt, value_type: vt, keyframes: [] };
        d.timeline.tracks.push(tr);
      }
      const t = Math.max(0, r3(op.t));
      const kf: KeyframeSpec = { t, v: clone(op.v), ease: op.ease ?? "ease_in_out_cubic" };
      if (op.replace_t !== undefined) {
        tr.keyframes = tr.keyframes.filter((k) => Math.abs(k.t - op.replace_t!) >= 0.015);
      }
      const idx = tr.keyframes.findIndex((k) => Math.abs(k.t - t) < 0.015);
      if (idx >= 0) tr.keyframes[idx] = kf;
      else tr.keyframes.push(kf);
      tr.keyframes.sort((a, b) => a.t - b.t);
      return { ok: true };
    }
    case "delete_keyframe": {
      const tgt = resolveTimelineTarget(op.target, d.nodes, partMap);
      const tr = d.timeline.tracks.find((x) => x.target === tgt || x.id === op.target);
      if (!tr) return { ok: true };
      tr.keyframes = tr.keyframes.filter((k) => Math.abs(k.t - op.t) >= 0.015);
      if (tr.keyframes.length === 0) d.timeline.tracks = d.timeline.tracks.filter((x) => x.id !== tr.id);
      return { ok: true };
    }
    case "shift_keyframes": {
      const resolvedTgt = op.target ? resolveTimelineTarget(op.target, d.nodes, partMap) : undefined;
      const resolvedPre = op.target_prefix ? resolveTimelineTarget(op.target_prefix, d.nodes, partMap) : undefined;
      for (const tr of d.timeline.tracks) {
        if (resolvedTgt && tr.target !== resolvedTgt && tr.id !== op.target) continue;
        if (resolvedPre && !tr.target.startsWith(resolvedPre) && !tr.target.startsWith(op.target_prefix!)) continue;
        for (const kf of tr.keyframes) {
          if (typeof op.delta_t === "number" && Number.isFinite(op.delta_t)) {
            kf.t = Math.max(0, r3(kf.t + op.delta_t));
          }
          if (typeof op.delta_v === "number" && typeof kf.v === "number") {
            kf.v = r3(kf.v + op.delta_v);
          } else if (Array.isArray(op.delta_v) && Array.isArray(kf.v)) {
            kf.v = [r3(kf.v[0] + op.delta_v[0]), r3(kf.v[1] + op.delta_v[1]), r3(kf.v[2] + op.delta_v[2])];
          }
        }
        tr.keyframes.sort((a, b) => a.t - b.t);
      }
      return { ok: true };
    }
    case "batch_shift_nodes": {
      const idSet = op.ids ? new Set(op.ids.map((r) => resolveNodeIdRef(r, d.nodes, partMap))) : null;
      for (const n of d.nodes) {
        if (idSet && !idSet.has(n.id)) continue;
        if (op.tag && !n.tags?.includes(op.tag)) continue;
        if (op.delta_position) {
          n.position = [r3(n.position[0] + op.delta_position[0]), r3(n.position[1] + op.delta_position[1]), r3(n.position[2] + op.delta_position[2])];
        }
        if (op.delta_rotation_deg) {
          n.rotation_deg = [r3(n.rotation_deg[0] + op.delta_rotation_deg[0]), r3(n.rotation_deg[1] + op.delta_rotation_deg[1]), r3(n.rotation_deg[2] + op.delta_rotation_deg[2])];
        }
      }
      return { ok: true };
    }
    case "patch_macro_instance":
    case "upsert_socket_route":
    case "delete_socket_route":
      return { ok: false, code: "OP_REQUIRES_ASSEMBLY", message: "Use the assembly compiler for instance and route edits." };
    default:
      return { ok: false, code: "OP_UNKNOWN", message: "Unsupported macro operation." };
  }
}

export function applyMacroOperationsToScene(
  baseScene: SceneIr,
  operations: MacroPatchOperation[],
  ctx: MacroOpResolveContext = {}
): { ok: true; scene: SceneIr; diagnostics: ImportDiagnostic[] } | { ok: false; diagnostics: ImportDiagnostic[] } {
  const draft = clone(baseScene);
  for (let i = 0; i < operations.length; i++) {
    let res;
    try {
      res = applySingleMacroOperation(draft, operations[i], ctx);
    } catch (error) {
      return { ok: false, diagnostics: [{ severity: "error", code: "OP_INVALID", message: "operations[" + i + "]: " + String(error) }] };
    }
    if (!res.ok) {
      return { ok: false, diagnostics: [{ severity: "error", code: res.code, message: `operations[${i}]: ${res.message}` }] };
    }
  }
  const val = validateSceneIr(draft);
  if (!val.ok) {
    return { ok: false, diagnostics: val.issues.map((it) => ({ severity: "error", code: "IR_VALIDATION", message: `${it.path}: ${it.message}` })) };
  }
  return {
    ok: true,
    scene: val.scene,
    diagnostics: [{ severity: "info", code: "MACRO_OPS_OK", message: `Applied ${operations.length} macro operation(s).` }],
  };
}

/**
 * Coalesces a single table/AI operation into `scene.macro_assembly` so parametric
 * re-expansion preserves subsequent node/keyframe/annotation/network/lighting edits.
 */
export function coalesceOperationIntoMacroAssembly(asmRaw: Record<string, unknown>, op: MacroPatchOperation): Record<string, unknown> {
  const asm = clone(asmRaw) as Record<string, unknown> & {
    cutaway?: Record<string, unknown>;
    lighting?: Record<string, unknown>;
    camera?: Record<string, unknown>;
    solver?: Record<string, unknown>;
    instances?: Record<string, unknown>[];
    sim_instances?: Record<string, unknown>[];
    socket_routes?: Record<string, unknown>[];
    operations?: MacroPatchOperation[];
  };

  if (op.op === "set_cutaway") { asm.cutaway = { ...(asm.cutaway ?? {}), ...clone(op.patch) }; return asm; }
  if (op.op === "set_lighting") { asm.lighting = { ...(asm.lighting ?? {}), ...clone(op.patch) }; return asm; }
  if (op.op === "set_camera") {
    const { mode: _m, ...camPatch } = op.patch;
    asm.camera = { ...(asm.camera ?? {}), ...clone(camPatch) };
    return asm;
  }
  if (op.op === "set_solver") { asm.solver = { ...(asm.solver ?? {}), ...clone(op.patch) }; return asm; }
  if (op.op === "set_scene_meta") {
    if (op.title !== undefined) asm.title = op.title;
    if (op.description !== undefined) asm.description = op.description;
    if (op.scope_notice !== undefined) asm.scope_notice = op.scope_notice;
    if (op.scene_id !== undefined) asm.scene_id = op.scene_id;
    if (op.domain_packs !== undefined) asm.domain_packs = [...op.domain_packs];
    return asm;
  }
  if (op.op === "patch_macro_instance") {
    const list = op.kind === "geom" ? asm.instances : asm.sim_instances;
    const item = list?.find((x) => x.id === op.id);
    if (item) {
      if (op.inputs) item.inputs = { ...((item.inputs as Record<string, unknown>) ?? {}), ...op.inputs };
      if (op.name !== undefined) item.name = op.name;
      if (op.pos_mm !== undefined) item.pos_mm = [...op.pos_mm];
      if (op.rot_deg !== undefined) item.rot_deg = [...op.rot_deg];
    }
    return asm;
  }
  if (op.op === "upsert_socket_route") {
    asm.socket_routes = asm.socket_routes ?? [];
    const ln = String(op.route.line_no ?? "");
    const idx = asm.socket_routes.findIndex((r) => r.line_no === ln);
    if (idx >= 0) asm.socket_routes[idx] = clone(op.route);
    else asm.socket_routes.push(clone(op.route));
    return asm;
  }
  if (op.op === "delete_socket_route") {
    asm.socket_routes = (asm.socket_routes ?? []).filter((r) => r.line_no !== op.line_no);
    return asm;
  }

  const ops = [...(asm.operations ?? [])];
  if (op.op === "upsert_param") {
    // Stop at a delete so a later recreation keeps its ordering.
    for (let i = ops.length - 1; i >= 0; i--) {
      const prev = ops[i];
      if (prev.op === "delete_param" && prev.id === op.param.id) break;
      if (prev.op === "upsert_param" && prev.param.id === op.param.id) {
        ops[i] = clone(op);
        asm.operations = ops;
        return asm;
      }
    }
  }
  if (op.op === "patch_node") {
    const prevIdx = ops.findIndex((x) => x.op === "patch_node" && x.id === op.id);
    if (prevIdx >= 0) {
      const prev = ops[prevIdx] as Extract<MacroPatchOperation, { op: "patch_node" }>;
      ops[prevIdx] = {
        op: "patch_node",
        id: op.id,
        patch: prev.patch || op.patch ? { ...(prev.patch ?? {}), ...(op.patch ?? {}) } : undefined,
        geom_patch: prev.geom_patch || op.geom_patch ? { ...(prev.geom_patch ?? {}), ...(op.geom_patch ?? {}) } : undefined,
        bindings_patch: prev.bindings_patch || op.bindings_patch ? { ...(prev.bindings_patch ?? {}), ...(op.bindings_patch ?? {}) } : undefined,
      };
      asm.operations = ops;
      return asm;
    }
  }
  ops.push(clone(op));
  asm.operations = ops;
  return asm;
}
