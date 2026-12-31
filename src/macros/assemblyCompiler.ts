import { compileMacroAssemblyV2ToUxml } from "./macroToUxmlCompiler";
import { buildStoryboardPreset, compileStoryboardToTracks, type StoryboardPresetId } from "../camera/storyboardPresets";
import type {
  AnnotationSpec,
  AudioCueSpec,
  ColliderSpec,
  CutawaySpec,
  DomainPackId,
  EmitterSpec,
  KinematicJointSpec,
  LengthUnit,
  LightingSpec,
  MaterialSpec,
  NodeSpec,
  ParamSpec,
  RuleSpec,
  SceneIr,
  SimNetworkSpec,
  SimScenarioSpec,
  StoryboardShotSpec,
  TrackSpec,
} from "../contracts/ir";
import { validateSceneIr } from "../contracts/validate";
import type { ImportDiagnostic } from "../import/types";
import type { UxmlAdapterGraph } from "../import/uxml/types";
import { toUxmlXml } from "../import/uxml/uxmlWriter";
import { expandGeomMacroInstances } from "./geom/geomMacroEngine";
import type { MacroGeomDef, MacroGeomInstance, ResolvedSocket } from "./geom/types";
import {
  applyMacroOperationsToScene,
  coalesceOperationIntoMacroAssembly,
  resolveJointRefs,
  resolveTimelineTarget,
  type MacroOperationsDocV1,
  type MacroPatchOperation,
} from "./operations";
import { expandSimMacroInstances } from "./sim/simMacroEngine";
import type { MacroSimDef, MacroSimInstance } from "./sim/types";
import { compileSocketRoutes, type SocketRouteSpec } from "./socketRouter";

export type MacroAnnotationSpec = AnnotationSpec & { anchor_socket?: string; anchor_part?: string };

export interface MacroAssemblyV1 {
  schema_version: "macro-assembly-v1";
  provenance: "AI_BLUEPRINT_ILLUSTRATIVE" | "USER_AUTHORED";
  scene_id?: string;
  title: string;
  description?: string;
  domain_packs?: DomainPackId[];
  scope_notice?: string;
  units: { length: LengthUnit; time?: "s" };
  solver?: Partial<SceneIr["solver"]>;
  camera?: Partial<SceneIr["camera"]>;
  cutaway?: Partial<CutawaySpec>;
  lighting?: LightingSpec;
  geom_macros?: MacroGeomDef[];
  sim_macros?: MacroSimDef[];
  instances: MacroGeomInstance[];
  socket_routes?: SocketRouteSpec[];
  sim_instances?: MacroSimInstance[];
  materials?: MaterialSpec[];
  nodes?: NodeSpec[];
  params?: ParamSpec[];
  rules?: RuleSpec[];
  joints?: KinematicJointSpec[];
  sim_network?: SimNetworkSpec;
  scenarios?: SimScenarioSpec[];
  emitters?: EmitterSpec[];
  colliders?: ColliderSpec[];
  annotations?: MacroAnnotationSpec[];
  audio_cues?: AudioCueSpec[];
  storyboard?: StoryboardShotSpec[];
  timeline?: { tracks: TrackSpec[] };
  animation_hints?: { cutaway_axis?: "x" | "y" | "z"; storyboard_preset?: StoryboardPresetId; duration_s?: number };
  operations?: MacroPatchOperation[];
}

export type MacroAssemblyCompileResult =
  | { ok: true; scene: SceneIr; uxmlXml: string; sockets: Record<string, ResolvedSocket>; nodeIdByPartFqn?: Record<string, string>; geomCounts: Record<string, number>; diagnostics: ImportDiagnostic[] }
  | { ok: false; diagnostics: ImportDiagnostic[] };

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function mergeUniqueById<T extends { id: string }>(base: T[], extra: T[] | undefined): T[] {
  if (!extra?.length) return base;
  const out = [...base];
  const idxMap = new Map(out.map((item, i) => [item.id, i]));
  for (const item of extra) {
    const idx = idxMap.get(item.id);
    if (idx !== undefined) out[idx] = clone(item);
    else {
      idxMap.set(item.id, out.length);
      out.push(clone(item));
    }
  }
  return out;
}

export function compileMacroAssembly(
  raw: unknown,
  targetSceneUnit: "m" | "mm" | "ft" = "m",
  extraGeomMacros: MacroGeomDef[] = [],
  extraSimMacros: MacroSimDef[] = []
): MacroAssemblyCompileResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, diagnostics: [{ severity: "error", code: "ASM_NOT_OBJECT", message: "Assembly root must be JSON object." }] };
  }
  if ((raw as Record<string, unknown>).schema_version === "macro-assembly-v2") {
    return compileMacroAssemblyV2ToUxml(raw, targetSceneUnit, extraGeomMacros, extraSimMacros);
  }
  const asm = raw as Partial<MacroAssemblyV1>;
  if (asm.schema_version !== "macro-assembly-v1") {
    return { ok: false, diagnostics: [{ severity: "error", code: "ASM_SCHEMA_VERSION", message: "Expected schema_version 'macro-assembly-v1'." }] };
  }
  const hasInst = Array.isArray(asm.instances) && asm.instances.length > 0;
  const hasStandaloneNodes = Array.isArray(asm.nodes) && asm.nodes.length > 0;
  const hasOps = Array.isArray(asm.operations) && asm.operations.length > 0;
  if (!asm.title || !asm.units?.length || (!hasInst && !hasStandaloneNodes && !hasOps)) {
    return { ok: false, diagnostics: [{ severity: "error", code: "ASM_INCOMPLETE", message: "Requires title, units.length, and >= 1 instance, node, or operation." }] };
  }

  const geomRes = expandGeomMacroInstances(asm.instances ?? [], [...extraGeomMacros, ...(asm.geom_macros ?? [])], asm.units.length, targetSceneUnit);
  if (!geomRes.ok) return { ok: false, diagnostics: geomRes.diagnostics };
  const routeRes = compileSocketRoutes(asm.socket_routes ?? [], geomRes.sockets, asm.units.length, targetSceneUnit);
  if (!routeRes.ok) return { ok: false, diagnostics: [...geomRes.diagnostics, ...routeRes.diagnostics] };
  const simRes = expandSimMacroInstances(asm.sim_instances ?? [], [...extraSimMacros, ...(asm.sim_macros ?? [])], geomRes.sockets, geomRes.partBounds, geomRes.nodeIdByPartFqn);
  if (!simRes.ok) return { ok: false, diagnostics: [...geomRes.diagnostics, ...routeRes.diagnostics, ...simRes.diagnostics] };

  let materials = mergeUniqueById([...geomRes.materials], routeRes.materials);
  materials = mergeUniqueById(materials, asm.materials);

  let allNodes = [...geomRes.nodes, ...routeRes.nodes].map((n) => {
    const patches = simRes.nodeBindingPatches.filter((p) => p.nodeId === n.id);
    if (!patches.length) return n;
    const merged = { ...(n.bindings ?? {}) } as Record<string, unknown>;
    for (const p of patches) Object.assign(merged, p.bindings);
    return { ...n, bindings: merged as typeof n.bindings };
  });
  allNodes = mergeUniqueById(allNodes, asm.nodes);

  const uxmlGraph: UxmlAdapterGraph = {
    schemaVersion: "uxml-topology-v1", profile: "UXML-TOPOLOGY-FULL",
    header: { projectId: "CutawayMotionStudio", modelId: asm.title, createdBy: "DualMacro+SocketRouter v0.14", createdAt: new Date().toISOString(), purpose: "unified-macro-skid" },
    sources: [{ id: "SRC-MACRO", format: "MACRO_ASSEMBLY", name: asm.title, role: asm.provenance ?? "AI_BLUEPRINT_ILLUSTRATIVE" }],
    mappings: [], units: { coordinates: asm.units.length.toUpperCase(), bore: "MM", length: asm.units.length.toUpperCase(), weight: "KG", pressure: "kPa", temperature: "C" },
    pipelines: routeRes.uxmlPipelines, components: [...geomRes.uxmlComponents, ...routeRes.uxmlComponents], anchors: [...geomRes.uxmlAnchors, ...routeRes.uxmlAnchors],
    ports: [...geomRes.uxmlPorts, ...routeRes.uxmlPorts], segments: routeRes.uxmlSegments, supports: routeRes.uxmlSupports, topologyHints: [], rayEvidence: [],
    lossContract: [{ id: "LC-MACRO", severity: "INFO", code: "AI_MACRO_CONCEPTUAL_ONLY", message: "Conceptual Dual-Macro skid — NOT certified for mechanical design." }],
    diagnostics: [], adapter: { name: "cutaway-motion-studio-macro-engine", version: "0.14.0" },
  };
  const uxmlXml = toUxmlXml(uxmlGraph);

  const resolvedAnns: AnnotationSpec[] = [...routeRes.annotations, ...simRes.annotations];
  for (const rawAnn of asm.annotations ?? []) {
    const ann: MacroAnnotationSpec = clone(rawAnn);
    if (ann.anchor_socket && geomRes.sockets[ann.anchor_socket]) {
      ann.anchor = [...geomRes.sockets[ann.anchor_socket].posScene];
    } else if (ann.anchor_part) {
      const nid = geomRes.nodeIdByPartFqn[ann.anchor_part] ?? ann.anchor_part;
      const nd = allNodes.find((n) => n.id === nid);
      if (nd) ann.anchor = [...nd.position];
    }
    delete ann.anchor_socket;
    delete ann.anchor_part;
    const idx = resolvedAnns.findIndex((a) => a.id === ann.id);
    if (idx >= 0) resolvedAnns[idx] = ann;
    else resolvedAnns.push(ann);
  }

  const resolvedJoints = (asm.joints ?? []).map((j) =>
    resolveJointRefs(clone(j) as unknown as Record<string, unknown>, allNodes, geomRes.nodeIdByPartFqn) as unknown as KinematicJointSpec
  );

  const emitters = mergeUniqueById(simRes.emitters, asm.emitters);
  const colliders = mergeUniqueById(simRes.colliders, asm.colliders);
  const audioCues = mergeUniqueById(simRes.audio_cues, asm.audio_cues);
  const params = mergeUniqueById(simRes.params, asm.params);
  const rules = mergeUniqueById(simRes.rules, asm.rules);

  const sceneId = asm.scene_id || asm.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 32) || "macro_scene";
  const draftScene: SceneIr = {
    schema_version: "motion-scene-ir-v1",
    scene_id: sceneId,
    title: asm.title,
    description: asm.description ?? "Compiled from Unified Dual-Macro + Socket Routes.",
    provenance: asm.provenance === "USER_AUTHORED" ? "USER_AUTHORED" : "DEMO_ILLUSTRATIVE_ONLY",
    domain_packs: asm.domain_packs ? [...asm.domain_packs] : undefined,
    units: { length: targetSceneUnit, time: "s" },
    scope_notice: asm.scope_notice ?? "Illustrative Dual-Macro cutaway visualization — NOT for certified engineering design.",
    solver: {
      fixed_dt_s: asm.solver?.fixed_dt_s ?? 0.016,
      max_substeps: asm.solver?.max_substeps ?? 4,
      particle_capacity: asm.solver?.particle_capacity ?? (emitters.length > 0 ? 1200 : 0),
      rng_seed: asm.solver?.rng_seed ?? 909,
      duration_s: asm.solver?.duration_s ?? asm.animation_hints?.duration_s ?? 10,
      loop: asm.solver?.loop ?? true,
    },
    params,
    rules,
    joints: resolvedJoints.length ? resolvedJoints : undefined,
    sim_network: asm.sim_network ? clone(asm.sim_network) : undefined,
    scenarios: asm.scenarios ? clone(asm.scenarios) : undefined,
    lighting: asm.lighting ? clone(asm.lighting) : undefined,
    camera: {
      position: asm.camera?.position ? [...asm.camera.position] : [0, 1.0, 14.2],
      target: asm.camera?.target ? [...asm.camera.target] : [0, 0.2, 0],
      fov_deg: asm.camera?.fov_deg ?? 38,
      projection: asm.camera?.projection ?? "perspective",
      path_mode: asm.camera?.path_mode ?? "catmull_rom_spline",
    },
    cutaway: {
      enabled: asm.cutaway?.enabled ?? true,
      mode: asm.cutaway?.mode,
      axis: asm.cutaway?.axis ?? asm.animation_hints?.cutaway_axis ?? "z",
      offset: asm.cutaway?.offset ?? 0.22,
      invert: asm.cutaway?.invert ?? false,
      box_min: asm.cutaway?.box_min ? [...asm.cutaway.box_min] : undefined,
      box_max: asm.cutaway?.box_max ? [...asm.cutaway.box_max] : undefined,
      affect_mask: asm.cutaway?.affect_mask,
      cap_fill: asm.cutaway?.cap_fill ?? true,
      cap_color: asm.cutaway?.cap_color ?? "#f97316",
      cap_hatch: asm.cutaway?.cap_hatch ?? true,
    },
    materials,
    imported_assets: [],
    nodes: allNodes,
    emitters,
    colliders,
    annotations: resolvedAnns,
    audio_cues: audioCues,
    storyboard: asm.storyboard ? clone(asm.storyboard) : [],
    macro_assembly: clone(asm) as Record<string, unknown>,
    timeline: { tracks: [] },
  };

  if (asm.animation_hints?.storyboard_preset && (!draftScene.storyboard || draftScene.storyboard.length === 0)) {
    const shots = buildStoryboardPreset(draftScene, asm.animation_hints.storyboard_preset);
    draftScene.storyboard = shots;
  }
  if (draftScene.storyboard && draftScene.storyboard.length > 0) {
    const c = compileStoryboardToTracks(draftScene.storyboard, draftScene.timeline.tracks, draftScene.solver.loop);
    draftScene.timeline.tracks = c.tracks;
    draftScene.solver.duration_s = Math.max(draftScene.solver.duration_s, c.maxDuration);
  }
  if (asm.timeline?.tracks?.length) {
    const extraTracks = asm.timeline.tracks.map((tr) => ({
      ...clone(tr),
      target: resolveTimelineTarget(tr.target, allNodes, geomRes.nodeIdByPartFqn),
    }));
    draftScene.timeline.tracks = mergeUniqueById(draftScene.timeline.tracks, extraTracks);
  }

  let finalScene = draftScene;
  if (asm.operations?.length) {
    const opRes = applyMacroOperationsToScene(draftScene, asm.operations, {
      sockets: geomRes.sockets,
      nodeIdByPartFqn: geomRes.nodeIdByPartFqn,
    });
    if (!opRes.ok) {
      return { ok: false, diagnostics: [...geomRes.diagnostics, ...routeRes.diagnostics, ...simRes.diagnostics, ...opRes.diagnostics] };
    }
    finalScene = opRes.scene;
    finalScene.macro_assembly = clone(asm) as Record<string, unknown>;
  } else {
    const valid = validateSceneIr(draftScene);
    if (!valid.ok) {
      return {
        ok: false,
        diagnostics: [
          ...geomRes.diagnostics,
          ...routeRes.diagnostics,
          ...simRes.diagnostics,
          ...valid.issues.map((it) => ({ severity: "error" as const, code: "IR_VALIDATION", message: `${it.path}: ${it.message}` })),
        ],
      };
    }
    finalScene = valid.scene;
  }

  const mergedCounts: Record<string, number> = { ...geomRes.counts };
  for (const [k, v] of Object.entries(routeRes.counts)) mergedCounts[k] = (mergedCounts[k] ?? 0) + v;
  return { ok: true, scene: finalScene, uxmlXml, sockets: geomRes.sockets, nodeIdByPartFqn: geomRes.nodeIdByPartFqn, geomCounts: mergedCounts, diagnostics: [...geomRes.diagnostics, ...routeRes.diagnostics, ...simRes.diagnostics] };
}

export function compileOrApplyMacroJson(
  raw: unknown,
  currentScene: SceneIr | null,
  targetSceneUnit: "m" | "mm" | "ft" = "m",
  extraGeomMacros: MacroGeomDef[] = [],
  extraSimMacros: MacroSimDef[] = []
): MacroAssemblyCompileResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, diagnostics: [{ severity: "error", code: "ASM_NOT_OBJECT", message: "Macro payload must be JSON object." }] };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema_version === "motion-scene-ir-v1") {
    const val = validateSceneIr(obj);
    if (!val.ok) {
      return { ok: false, diagnostics: val.issues.map((it) => ({ severity: "error" as const, code: "IR_VALIDATION", message: `${it.path}: ${it.message}` })) };
    }
    const sockets = val.scene.macro_assembly
      ? (() => {
          const r = compileMacroAssembly(val.scene.macro_assembly, val.scene.units.length, extraGeomMacros, extraSimMacros);
          return r.ok ? r.sockets : {};
        })()
      : {};
    return {
      ok: true,
      scene: val.scene,
      uxmlXml: "",
      sockets,
      geomCounts: {},
      diagnostics: [{ severity: "info", code: "IR_SCENE_OK", message: `Validated motion-scene-ir-v1 (${val.scene.nodes.length} nodes).` }],
    };
  }
  if (obj.model && Array.isArray(obj.operations)) {
    const stage1 = compileOrApplyMacroJson(obj.model, currentScene, targetSceneUnit, extraGeomMacros, extraSimMacros);
    if (!stage1.ok) return stage1;
    const opsDoc = { schema_version: "macro-operations-v1", operations: obj.operations };
    return compileOrApplyMacroJson(opsDoc, stage1.scene, stage1.scene.units.length, extraGeomMacros, extraSimMacros);
  }
  if (obj.schema_version === "macro-operations-v1") {
    if (!currentScene) {
      return { ok: false, diagnostics: [{ severity: "error", code: "NO_ACTIVE_SCENE", message: "Cannot apply macro-operations-v1 without an active scene." }] };
    }
    const doc = obj as unknown as Partial<MacroOperationsDocV1>;
    if (!Array.isArray(doc.operations) || !doc.operations.length) {
      return { ok: false, diagnostics: [{ severity: "error", code: "OPS_EMPTY", message: "macro-operations-v1 requires non-empty operations[] array." }] };
    }
    if (doc.operations.some(op => !op || typeof op.op !== "string")) {
      return { ok: false, diagnostics: [{ severity: "error", code: "OP_INVALID", message: "Expected an operation object." }] };
    }
    if (currentScene.macro_assembly) {
      let nextAsm = clone(currentScene.macro_assembly);
      for (const op of doc.operations) {
        if (op.op === "patch_macro_instance") {
          const list = op.kind === "geom" ? nextAsm.instances : op.kind === "sim" ? nextAsm.sim_instances : null;
          if (!Array.isArray(list) || !list.some(item => item?.id === op.id)) {
            return { ok: false, diagnostics: [{ severity: "error", code: "OP_UNKNOWN_INSTANCE", message: "Unknown instance " + op.id }] };
          }
        }
        try {
          nextAsm = coalesceOperationIntoMacroAssembly(nextAsm, op);
        } catch (error) {
          return { ok: false, diagnostics: [{ severity: "error", code: "OP_INVALID", message: String(error) }] };
        }
      }
      const compiled = compileMacroAssembly(nextAsm, currentScene.units.length, extraGeomMacros, extraSimMacros);
      if (compiled.ok) compiled.scene.scene_id = currentScene.scene_id;
      return compiled;
    }
    const hasMacroOnlyOp = doc.operations.some((op) => op.op === "patch_macro_instance" || op.op === "upsert_socket_route" || op.op === "delete_socket_route");
    if (hasMacroOnlyOp) {
      return { ok: false, diagnostics: [{ severity: "error", code: "NO_MACRO_ASSEMBLY", message: "patch_macro_instance / socket_route ops require a macro-assembly-v1 scene." }] };
    }
    const applied = applyMacroOperationsToScene(currentScene, doc.operations);
    if (!applied.ok) return { ok: false, diagnostics: applied.diagnostics };
    return { ok: true, scene: applied.scene, uxmlXml: "", sockets: {}, geomCounts: {}, diagnostics: applied.diagnostics };
  }
  return compileMacroAssembly(raw, targetSceneUnit, extraGeomMacros, extraSimMacros);
}
