import { create } from "zustand";
import { buildStoryboardPreset, compileStoryboardToTracks, type StoryboardPresetId } from "../camera/storyboardPresets";
import type {
  AnnotationSpec, AudienceShellId, CameraPathMode, CutawaySpec, EaseKind, EngineFrame, ImportedAssetSpec,
  KeyframeSpec, KinematicJointSpec, LightingSpec, MaterialSpec, NodeKind, NodeSpec, SceneIr, StoryboardShotSpec,
  ValidationIssue, Vec3,
} from "../contracts/ir";
import { validateSceneIr } from "../contracts/validate";
import type { ImportDiagnostic, UxmlSubtreePayload } from "../import";
import {
  applySingleMacroOperation, coalesceOperationIntoMacroAssembly, compileMacroAssembly, compileOrApplyMacroJson,
  getAllPackGeomMacros, loadMacroLibrary, persistMacroLibrary, resolveSmartRouteKind,
  type MacroAssemblyV1, type MacroGeomDef, type MacroPatchOperation,
  type MacroSimDef, type ResolvedSocket, type RouteKind, type SavedMacroLibrary,
} from "../macros";
import type { SelectedCameraWaypoint } from "../contracts/ir";

export type CameraMode = "orbit" | "authored";
export type InspectorTab = "controls" | "sim" | "author" | "camera" | "materials" | "import" | "ai" | "export" | "json";
export type TableEntityTabId =
  | "nodes" | "annotations" | "params" | "rules" | "network" | "joints"
  | "scenarios" | "timeline" | "materials" | "fx" | "scene" | "macro";
export type TransformMode = "translate" | "rotate" | "scale";
export interface DirectorOverlaySpec { storyboard_preset?: StoryboardPresetId; cutaway_axis?: "x" | "y" | "z"; callouts?: { node_id: string; text: string; subtext?: string }[]; }

const MAX_UNDO = 100, r3 = (n: number): number => Math.round(n * 1000) / 1000, cloneScene = (s: SceneIr): SceneIr => JSON.parse(JSON.stringify(s));
const makeId = (pre: string, ex: Set<string>): string => { let k = 1; while (ex.has(`${pre}_${k}`)) k++; return `${pre}_${k}`; };
function computeMacroRuntimeContext(scene: SceneIr | null, lib: SavedMacroLibrary): { sockets: Record<string, ResolvedSocket>; nodeIdByPartFqn: Record<string, string> } {
  if (!scene?.macro_assembly) return { sockets: {}, nodeIdByPartFqn: {} };
  const res = compileMacroAssembly(scene.macro_assembly, scene.units.length, lib.geom_macros, lib.sim_macros);
  return res.ok ? { sockets: res.sockets, nodeIdByPartFqn: res.nodeIdByPartFqn ?? {} } : { sockets: {}, nodeIdByPartFqn: {} };
}

interface StudioState {
  scene: SceneIr | null; rawJson: string; issues: ValidationIssue[]; undoStack: SceneIr[]; redoStack: SceneIr[];
  frame: EngineFrame | null; backend: "RUST_WASM" | "TS_FALLBACK" | "IDLE"; playing: boolean; speed: number;
  activeShell: AudienceShellId; cameraMode: CameraMode; showCameraPath: boolean; showSocketGizmos: boolean; showJointGizmos: boolean; showCaptions: boolean; transformMode: TransformMode;
  snapToGrid: boolean; snapStep: number; cutawayOffset: number; cutawayCapFill: boolean; cutawayCapHatch: boolean; cutawayCapColor: string;
  explodeOverride: number | null; showLabels: boolean; audioEnabled: boolean; showTimelineEditor: boolean;
  showDynamicTable: boolean; tableEntityTab: TableEntityTabId; tableFilterText: string;
  inspectorTab: InspectorTab; selectedNodeId: string | null; selectedWaypointIndex: number | null; selectedCamWp: SelectedCameraWaypoint | null;
  selectedSocketFqn: string | null; resolvedSockets: Record<string, ResolvedSocket>; userMacroLibrary: SavedMacroLibrary;
  selectedMaterialId: string | null; selectedKf: { trackId: string; index: number } | null; projectedAnchors: Record<string, { x: number; y: number; visible: boolean }>;
  wireComposerMode: boolean; wireRouteKind: RouteKind; wireFirstSocketFqn: string | null; wireStatusMsg: string; inspectedNodeId: string | null;

  hydrateMacroLibrary: () => Promise<void>; saveMacrosToLibrary: (geom: MacroGeomDef[], sim: MacroSimDef[]) => Promise<void>; removeMacroFromLibrary: (kind: "geom" | "sim", macroId: string) => Promise<void>;
  loadSceneObject: (raw: unknown) => boolean; loadSceneJson: (text: string) => boolean; commitSceneMutation: (mutator: (draft: SceneIr) => void) => void; undo: () => void; redo: () => void;
  executeMacroOperation: (op: MacroPatchOperation) => { ok: boolean; error?: string };
  removeMacroOperationAt: (index: number) => { ok: boolean; error?: string };
  detachMacroAssembly: () => void;
  applyCompiledMacroScene: (compiledScene: SceneIr, sockets?: Record<string, ResolvedSocket>) => void;
  runTwoStagePipeline: (modelRaw: unknown, opsRaw?: unknown, options?: { autoPlay?: boolean }) => { ok: boolean; scene?: SceneIr; sockets?: Record<string, ResolvedSocket>; diagnostics: ImportDiagnostic[] };
  updateMacroInstanceInput: (kind: "geom" | "sim", instanceId: string, key: string, value: number | boolean | string) => { ok: boolean; error?: string };
  addSocketRouteToAssembly: (fromSocket: string, toSocket: string, odMm?: number, routeKind?: RouteKind) => { ok: boolean; error?: string };
  spawnPackBlockToAssembly: (macroId: string) => { ok: boolean; error?: string };
  handleSocketClick: (fqn: string) => void;
  setWireComposerMode: (v: boolean) => void; setWireRouteKind: (rk: RouteKind) => void; setWireStatusMsg: (msg: string) => void; setInspectedNodeId: (id: string | null) => void;
  updateCutaway: (patch: Partial<CutawaySpec>) => void;
  updateLighting: (patch: Partial<LightingSpec>) => void;
  addJoint: (joint: KinematicJointSpec) => void;
  updateJoint: (id: string, patch: Partial<KinematicJointSpec>) => void;
  deleteJoint: (id: string) => void;
  addNode: (kind: NodeKind) => string | null; duplicateNode: (id: string) => void; deleteNode: (id: string) => void;
  updateNode: (id: string, patch: Partial<NodeSpec>) => void; updateNodeGeom: (id: string, geomPatch: Record<string, unknown>) => void; setNodeParent: (id: string, parentId: string | null) => void;
  setTubeWaypoint: (nodeId: string, index: number, pos: Vec3) => void; appendTubeWaypoint: (nodeId: string) => void; insertTubeMidpoint: (nodeId: string, afterIndex: number) => void; deleteTubeWaypoint: (nodeId: string, index: number) => void;
  setCameraPathMode: (mode: CameraPathMode) => void; setCameraTrackWaypoint: (kind: "position" | "target", kfIndex: number, pos: Vec3) => void;
  applyStoryboardPreset: (preset: StoryboardPresetId) => void; captureShotFromView: (pos: Vec3, target: Vec3) => string | null;
  updateStoryboardShot: (id: string, patch: Partial<StoryboardShotSpec>) => void; updateShotPoseFromView: (id: string, pos: Vec3, target: Vec3) => void;
  reorderStoryboardShot: (id: string, delta: -1 | 1) => void; duplicateStoryboardShot: (id: string) => void; deleteStoryboardShot: (id: string) => void; syncStoryboardToTracks: () => void;
  addMaterial: (template?: Partial<MaterialSpec>) => string | null; duplicateMaterial: (id: string) => string | null; updateMaterial: (id: string, patch: Partial<MaterialSpec>) => void; deleteMaterial: (id: string) => { ok: boolean; reason?: string };
  addEmitter: () => void; deleteEmitter: (id: string) => void; addAnnotation: (kind: AnnotationSpec["kind"]) => void; deleteAnnotation: (id: string) => void;
  registerImportedAsset: (asset: ImportedAssetSpec, bboxCenter?: Vec3) => string | null; registerImportedSubtree: (asset: ImportedAssetSpec, subtree: UxmlSubtreePayload, replaceSceneNodes?: boolean, autoCamera?: { position: Vec3; target: Vec3 }) => string | null;
  applyDirectorOverlay: (overlay: DirectorOverlaySpec) => { ok: boolean; addedCallouts: number };
  addTrack: (target: string, valueType: "scalar" | "vec3", initialValue: number | Vec3) => string | null; deleteTrack: (trackId: string) => void;
  upsertKeyframe: (trackId: string, timeS: number, value: number | Vec3, ease?: EaseKind) => void; moveKeyframe: (trackId: string, kfIndex: number, newTimeS: number) => void;
  updateKeyframe: (trackId: string, kfIndex: number, patch: Partial<KeyframeSpec>) => void; deleteKeyframe: (trackId: string, kfIndex: number) => void;
  captureCameraKeyframes: (timeS: number, pos: Vec3, target: Vec3) => void; captureNodeKeyframe: (nodeId: string, field: "position" | "rotation_deg" | "scale", timeS: number) => void; captureExplodeKeyframe: (timeS: number, factor: number) => void; captureCutawayBoxKeyframe: (timeS: number) => void; captureSunKeyframe: (timeS: number) => void;
  setFrame: (frame: EngineFrame, backend: "RUST_WASM" | "TS_FALLBACK") => void; setPlaying: (v: boolean) => void; setSpeed: (v: number) => void;
  setActiveShell: (s: AudienceShellId) => void; setCameraMode: (m: CameraMode) => void; setShowCameraPath: (v: boolean) => void; setShowSocketGizmos: (v: boolean) => void; setShowJointGizmos: (v: boolean) => void; setShowCaptions: (v: boolean) => void;
  setTransformMode: (m: TransformMode) => void; setSnapToGrid: (v: boolean) => void; setSnapStep: (v: number) => void;
  setCutawayOffset: (v: number) => void; setCutawayCapFill: (v: boolean) => void; setCutawayCapHatch: (v: boolean) => void; setCutawayCapColor: (v: string) => void;
  setExplodeOverride: (v: number | null) => void; setShowLabels: (v: boolean) => void; setAudioEnabled: (v: boolean) => void; setShowTimelineEditor: (v: boolean) => void;
  setShowDynamicTable: (v: boolean) => void; setTableEntityTab: (t: TableEntityTabId) => void; setTableFilterText: (q: string) => void;
  openDynamicTable: (tab?: TableEntityTabId, filter?: string) => void;
  setInspectorTab: (t: InspectorTab) => void; setSelectedNodeId: (id: string | null) => void; setSelectedWaypointIndex: (idx: number | null) => void;
  setSelectedCamWp: (wp: SelectedCameraWaypoint | null) => void; setSelectedSocketFqn: (fqn: string | null) => void; setSelectedMaterialId: (id: string | null) => void;
  setSelectedKf: (kf: { trackId: string; index: number } | null) => void; setProjectedAnchors: (a: Record<string, { x: number; y: number; visible: boolean }>) => void;
}

function restoredView(scene: SceneIr) {
  const authored = scene.storyboard?.length || scene.timeline.tracks.some(t => t.target === "camera.position");
  return {
    frame: null, selectedNodeId: scene.nodes[0]?.id ?? null, selectedMaterialId: scene.materials[0]?.id ?? null,
    selectedWaypointIndex: null, selectedCamWp: null, selectedSocketFqn: null, selectedKf: null,
    cameraMode: (authored ? "authored" : "orbit") as CameraMode,
    cutawayCapFill: scene.cutaway.cap_fill ?? true, cutawayCapHatch: scene.cutaway.cap_hatch ?? true,
    cutawayCapColor: scene.cutaway.cap_color ?? "#f97316",
  };
}

export const useStudioStore = create<StudioState>((set, get) => ({
  scene: null, rawJson: "", issues: [], undoStack: [], redoStack: [], frame: null, backend: "IDLE", playing: true, speed: 1,
  activeShell: (typeof window !== "undefined" && (() => { const sh = new URLSearchParams(window.location.search).get("shell"); return sh === "kids" ? "kids" : sh === "architect" ? "architect" : "studio"; })()) || "studio", cameraMode: "orbit", showCameraPath: true, showSocketGizmos: true, showJointGizmos: true, showCaptions: true, transformMode: "translate", snapToGrid: true, snapStep: 0.1,
  cutawayOffset: 0.15, cutawayCapFill: true, cutawayCapHatch: true, cutawayCapColor: "#f97316", explodeOverride: null, showLabels: true, audioEnabled: false,
  showTimelineEditor: true, showDynamicTable: false, tableEntityTab: "nodes", tableFilterText: "",
  inspectorTab: "controls", selectedNodeId: null, selectedWaypointIndex: null, selectedCamWp: null, selectedSocketFqn: null,
  resolvedSockets: {}, userMacroLibrary: { geom_macros: [], sim_macros: [] }, selectedMaterialId: null, selectedKf: null, projectedAnchors: {},
  wireComposerMode: false, wireRouteKind: "pipe", wireFirstSocketFqn: null, wireStatusMsg: "", inspectedNodeId: null,

  hydrateMacroLibrary: async () => { const lib = await loadMacroLibrary(); set((st) => ({ userMacroLibrary: lib, resolvedSockets: computeMacroRuntimeContext(st.scene, lib).sockets })); },
  saveMacrosToLibrary: async (geom, sim) => {
    const cur = get().userMacroLibrary, gm = new Map(cur.geom_macros.map((m) => [m.macro_id, m])), sm = new Map(cur.sim_macros.map((m) => [m.macro_id, m]));
    for (const m of geom) gm.set(m.macro_id, m); for (const m of sim) sm.set(m.macro_id, m);
    const next: SavedMacroLibrary = { geom_macros: Array.from(gm.values()), sim_macros: Array.from(sm.values()) }; await persistMacroLibrary(next); set({ userMacroLibrary: next });
  },
  removeMacroFromLibrary: async (kind, macroId) => {
    const cur = get().userMacroLibrary;
    const next: SavedMacroLibrary = kind === "geom" ? { geom_macros: cur.geom_macros.filter((m) => m.macro_id !== macroId), sim_macros: cur.sim_macros } : { geom_macros: cur.geom_macros, sim_macros: cur.sim_macros.filter((m) => m.macro_id !== macroId) };
    await persistMacroLibrary(next); set({ userMacroLibrary: next });
  },
  loadSceneObject: (raw) => {
    const res = validateSceneIr(raw); if (!res.ok) { set({ issues: res.issues }); return false; }
    const { scene, undoStack } = get();
    const history = scene ? [...undoStack.slice(-(MAX_UNDO - 1)), scene] : undoStack;
    set({ scene: res.scene, rawJson: JSON.stringify(res.scene, null, 2), issues: [], undoStack: history, redoStack: [], cameraMode: (res.scene.storyboard?.length ?? 0) > 0 || res.scene.timeline.tracks.some((t) => t.target === "camera.position") ? "authored" : "orbit", cutawayOffset: res.scene.cutaway.offset, cutawayCapFill: res.scene.cutaway.cap_fill ?? true, cutawayCapHatch: res.scene.cutaway.cap_hatch ?? true, cutawayCapColor: res.scene.cutaway.cap_color ?? "#f97316", explodeOverride: null, frame: null, selectedNodeId: res.scene.nodes[0]?.id ?? null, selectedWaypointIndex: null, selectedCamWp: null, selectedSocketFqn: null, resolvedSockets: computeMacroRuntimeContext(res.scene, get().userMacroLibrary).sockets, selectedMaterialId: res.scene.materials[0]?.id ?? null, selectedKf: null });
    return true;
  },
  loadSceneJson: (text) => {
    try { const res = validateSceneIr(JSON.parse(text)); if (!res.ok) { set({ rawJson: text, issues: res.issues }); return false; } const prev = get().scene; set((st) => ({ scene: res.scene, rawJson: JSON.stringify(res.scene, null, 2), issues: [], undoStack: prev ? [...st.undoStack.slice(-(MAX_UNDO - 1)), prev] : st.undoStack, redoStack: [], cameraMode: (res.scene.storyboard?.length ?? 0) > 0 || res.scene.timeline.tracks.some((t) => t.target === "camera.position") ? "authored" : st.cameraMode, cutawayOffset: res.scene.cutaway.offset, resolvedSockets: computeMacroRuntimeContext(res.scene, get().userMacroLibrary).sockets, selectedMaterialId: res.scene.materials[0]?.id ?? null, frame: null })); return true; }
    catch (e) { set({ rawJson: text, issues: [{ path: "$", message: String(e) }] }); return false; }
  },
  commitSceneMutation: (mutator) => { const cur = get().scene; if (!cur) return; const draft = cloneScene(cur); mutator(draft); const res = validateSceneIr(draft); if (!res.ok) { set({ issues: res.issues }); return; } set((st) => ({ scene: res.scene, rawJson: JSON.stringify(res.scene, null, 2), issues: [], undoStack: [...st.undoStack.slice(-(MAX_UNDO - 1)), cur], redoStack: [] })); },
  executeMacroOperation: (op) => {
    const cur = get().scene, lib = get().userMacroLibrary;
    if (!cur) return { ok: false, error: "No scene loaded." };
    if (op.op === "patch_macro_instance" || op.op === "upsert_socket_route" || op.op === "delete_socket_route") {
      const res = compileOrApplyMacroJson({ schema_version: "macro-operations-v1", operations: [op] }, cur, cur.units.length, lib.geom_macros, lib.sim_macros);
      if (!res.ok) {
        const msg = res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ");
        return { ok: false, error: msg };
      }
      get().applyCompiledMacroScene(res.scene, res.sockets);
      return { ok: true };
    }
    const draft = cloneScene(cur);
    const rtCtx = computeMacroRuntimeContext(cur, lib);
    const applied = applySingleMacroOperation(draft, op, rtCtx);
    if (!applied.ok) return { ok: false, error: `${applied.code}: ${applied.message}` };
    if (draft.macro_assembly) {
      draft.macro_assembly = coalesceOperationIntoMacroAssembly(draft.macro_assembly, op);
    }
    const val = validateSceneIr(draft);
    if (!val.ok) {
      set({ issues: val.issues });
      return { ok: false, error: val.issues.map((it) => `${it.path}: ${it.message}`).join("; ") };
    }
    set((st) => {
      let nextCamMode = st.cameraMode;
      if (op.op === "set_camera" && op.patch.mode) nextCamMode = op.patch.mode;
      else if (op.op === "upsert_storyboard_shot" || op.op === "sync_storyboard") nextCamMode = "authored";
      else if (op.op === "upsert_track" && op.track.target.startsWith("camera.")) nextCamMode = "authored";
      else if (op.op === "upsert_keyframe" && op.target.startsWith("camera.")) nextCamMode = "authored";
      return {
        scene: val.scene,
        rawJson: JSON.stringify(val.scene, null, 2),
        issues: [],
        undoStack: [...st.undoStack.slice(-(MAX_UNDO - 1)), cur],
        redoStack: [],
        cameraMode: nextCamMode,
        cutawayOffset: val.scene.cutaway.offset,
        cutawayCapFill: val.scene.cutaway.cap_fill ?? st.cutawayCapFill,
        cutawayCapHatch: val.scene.cutaway.cap_hatch ?? st.cutawayCapHatch,
        cutawayCapColor: val.scene.cutaway.cap_color ?? st.cutawayCapColor,
        selectedNodeId: op.op === "rename_node" && st.selectedNodeId === op.id ? op.new_id : (op.op === "delete_node" && st.selectedNodeId === op.id ? null : st.selectedNodeId),
      };
    });
    return { ok: true };
  },
  removeMacroOperationAt: (index) => {
    const cur = get().scene, lib = get().userMacroLibrary;
    if (!cur?.macro_assembly) return { ok: false, error: "Scene has no macro_assembly." };
    const nextAsm = JSON.parse(JSON.stringify(cur.macro_assembly)) as MacroAssemblyV1;
    const ops = [...(nextAsm.operations ?? [])];
    if (index < 0 || index >= ops.length) return { ok: false, error: "Invalid operation index." };
    ops.splice(index, 1);
    nextAsm.operations = ops;
    const res = compileMacroAssembly(nextAsm, cur.units.length, lib.geom_macros, lib.sim_macros);
    if (!res.ok) return { ok: false, error: res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ") };
    res.scene.scene_id = cur.scene_id;
    get().applyCompiledMacroScene(res.scene, res.sockets);
    return { ok: true };
  },
  detachMacroAssembly: () => {
    get().commitSceneMutation((d) => { delete d.macro_assembly; });
    set({ resolvedSockets: {} });
  },
  undo: () => { const { undoStack, scene, redoStack, userMacroLibrary } = get(); if (!undoStack.length || !scene) return; const prev = undoStack[undoStack.length - 1]; set({ ...restoredView(prev), scene: prev, rawJson: JSON.stringify(prev, null, 2), issues: [], resolvedSockets: computeMacroRuntimeContext(prev, userMacroLibrary).sockets, cutawayOffset: prev.cutaway.offset, undoStack: undoStack.slice(0, -1), redoStack: [...redoStack.slice(-(MAX_UNDO - 1)), scene] }); },
  redo: () => { const { redoStack, scene, undoStack, userMacroLibrary } = get(); if (!redoStack.length || !scene) return; const next = redoStack[redoStack.length - 1]; set({ ...restoredView(next), scene: next, rawJson: JSON.stringify(next, null, 2), issues: [], resolvedSockets: computeMacroRuntimeContext(next, userMacroLibrary).sockets, cutawayOffset: next.cutaway.offset, undoStack: [...undoStack.slice(-(MAX_UNDO - 1)), scene], redoStack: redoStack.slice(0, -1) }); },
  applyCompiledMacroScene: (compiledScene, sockets) => {
    const prev = get().scene, lib = get().userMacroLibrary;
    const hasCamFlight = (compiledScene.storyboard?.length ?? 0) > 0 || compiledScene.timeline.tracks.some((t) => t.target === "camera.position");
    set((st) => ({
      scene: compiledScene,
      rawJson: JSON.stringify(compiledScene, null, 2),
      issues: [],
      undoStack: prev ? [...st.undoStack.slice(-(MAX_UNDO - 1)), prev] : st.undoStack,
      redoStack: [],
      cameraMode: hasCamFlight ? "authored" : "orbit",
      cutawayOffset: compiledScene.cutaway.offset,
      cutawayCapFill: compiledScene.cutaway.cap_fill ?? true,
      cutawayCapHatch: compiledScene.cutaway.cap_hatch ?? true,
      cutawayCapColor: compiledScene.cutaway.cap_color ?? "#f97316",
      selectedNodeId: compiledScene.nodes[0]?.id ?? null,
      selectedMaterialId: compiledScene.materials[0]?.id ?? null,
      resolvedSockets: sockets ?? computeMacroRuntimeContext(compiledScene, lib).sockets,
      selectedSocketFqn: null,
      frame: null,
    }));
  },
  runTwoStagePipeline: (modelRaw, opsRaw, options) => {
    const lib = get().userMacroLibrary;
    const unit = get().scene?.units.length ?? "m";
    const stage1 = compileOrApplyMacroJson(modelRaw, get().scene, unit, lib.geom_macros, lib.sim_macros);
    if (!stage1.ok) return { ok: false, diagnostics: stage1.diagnostics };
    let finalScene = stage1.scene;
    let sockets = stage1.sockets;
    const diags = [...stage1.diagnostics];
    if (opsRaw !== undefined && opsRaw !== null && opsRaw !== "") {
      const normalizedOps = Array.isArray(opsRaw)
        ? { schema_version: "macro-operations-v1", operations: opsRaw }
        : (typeof opsRaw === "object" && !("schema_version" in (opsRaw as Record<string, unknown>)) && Array.isArray((opsRaw as Record<string, unknown>).operations))
          ? { schema_version: "macro-operations-v1", ...(opsRaw as Record<string, unknown>) }
          : opsRaw;
      const stage2 = compileOrApplyMacroJson(normalizedOps, finalScene, finalScene.units.length, lib.geom_macros, lib.sim_macros);
      diags.push(...stage2.diagnostics);
      if (!stage2.ok) return { ok: false, diagnostics: diags };
      finalScene = stage2.scene;
      sockets = stage2.sockets;
    }
    get().applyCompiledMacroScene(finalScene, sockets);
    if (options?.autoPlay !== false) set({ playing: true });
    return { ok: true, scene: finalScene, sockets, diagnostics: diags };
  },
  updateMacroInstanceInput: (kind, instanceId, key, value) => {
    const cur = get().scene, lib = get().userMacroLibrary; if (!cur?.macro_assembly) return { ok: false, error: "Scene has no macro_assembly." };
    const nextAsm = JSON.parse(JSON.stringify(cur.macro_assembly)) as MacroAssemblyV1;
    if (kind === "geom") { const inst = nextAsm.instances?.find((i) => i.id === instanceId); if (!inst) return { ok: false, error: "Instance not found." }; inst.inputs = { ...(inst.inputs ?? {}), [key]: value }; }
    else { const sim = nextAsm.sim_instances?.find((s) => s.id === instanceId); if (!sim) return { ok: false, error: "Sim instance not found." }; sim.inputs = { ...(sim.inputs ?? {}), [key]: Number(value) }; }
    const res = compileMacroAssembly(nextAsm, cur.units.length, lib.geom_macros, lib.sim_macros);
    if (!res.ok) return { ok: false, error: res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ") };
    res.scene.scene_id = cur.scene_id; get().applyCompiledMacroScene(res.scene, res.sockets); return { ok: true };
  },
  addSocketRouteToAssembly: (fromSocket, toSocket, odMm = 219.1, routeKind: RouteKind = "pipe") => {
    const cur = get().scene, lib = get().userMacroLibrary; if (!cur?.macro_assembly) return { ok: false, error: "Not a Dual-Macro assembly." };
    const nextAsm = JSON.parse(JSON.stringify(cur.macro_assembly)) as MacroAssemblyV1; nextAsm.socket_routes = nextAsm.socket_routes ?? [];
    const prefix = routeKind === "duct_rect" ? "DUCT" : routeKind === "structural_member" ? "MEMB" : routeKind === "wire" ? "PWR" : routeKind === "water_channel" ? "H2O" : "LINE";
    nextAsm.socket_routes.push({ line_no: `${prefix}-${nextAsm.socket_routes.length + 1}`, route_kind: routeKind, from_socket: fromSocket, to_socket: toSocket, od_mm: odMm, width_mm: odMm, height_mm: Math.round(odMm * 0.65), flow_color: routeKind === "wire" ? "#facc15" : "#38bdf8", flow_speed: 1.5 });
    const res = compileMacroAssembly(nextAsm, cur.units.length, lib.geom_macros, lib.sim_macros);
    if (!res.ok) return { ok: false, error: res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ") };
    res.scene.scene_id = cur.scene_id; get().applyCompiledMacroScene(res.scene, res.sockets); return { ok: true };
  },
  spawnPackBlockToAssembly: (macroId) => {
    const cur = get().scene, lib = get().userMacroLibrary;
    const def = [...getAllPackGeomMacros(), ...lib.geom_macros].find((m) => m.macro_id === macroId);
    if (!def) return { ok: false, error: `Unknown macro '${macroId}'.` };
    const inputs: Record<string, number | boolean | string> = {};
    for (const [k, f] of Object.entries(def.inputs_schema)) inputs[k] = f.default;
    const baseAsm: MacroAssemblyV1 = (cur?.macro_assembly && cur.macro_assembly.schema_version === "macro-assembly-v1")
      ? JSON.parse(JSON.stringify(cur.macro_assembly)) as MacroAssemblyV1
      : {
          schema_version: "macro-assembly-v1",
          provenance: "USER_AUTHORED",
          scene_id: cur?.scene_id ?? `block_asm_${Date.now().toString(36).slice(-4)}`,
          title: cur?.title ?? def.title,
          units: { length: "mm" },
          instances: [],
        };
    const count = baseAsm.instances.length;
    const slug = macroId.split(".")[1]?.split("@")[0]?.toUpperCase().slice(0, 6) || "BLK";
    const id = makeId(slug, new Set(baseAsm.instances.map((i) => i.id)));
    baseAsm.instances.push({
      id,
      name: def.title,
      macro_id: macroId,
      inputs,
      pos_mm: [(count - 1) * 3800, 0, 0],
    });
    const res = compileMacroAssembly(baseAsm, cur?.units.length ?? "m", lib.geom_macros, lib.sim_macros);
    if (!res.ok) return { ok: false, error: res.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ") };
    get().applyCompiledMacroScene(res.scene, res.sockets);
    return { ok: true };
  },
  handleSocketClick: (fqn) => {
    const st = get();
    set({ selectedSocketFqn: fqn });
    if (!st.wireComposerMode) return;
    if (!st.wireFirstSocketFqn || st.wireFirstSocketFqn === fqn) {
      set({ wireFirstSocketFqn: fqn, wireStatusMsg: `Origin socket: ${fqn} — click destination socket…` });
      return;
    }
    const sFrom = st.resolvedSockets[st.wireFirstSocketFqn];
    const sTo = st.resolvedSockets[fqn];
    const smartRk = (sFrom && sTo) ? resolveSmartRouteKind(sFrom.role, sTo.role, st.wireRouteKind) : st.wireRouteKind;
    const r = st.addSocketRouteToAssembly(st.wireFirstSocketFqn, fqn, 219.1, smartRk);
    set({
      wireFirstSocketFqn: null,
      wireStatusMsg: r.ok ? `Connected ${st.wireFirstSocketFqn} → ${fqn} (${smartRk})!` : (r.error ?? "Route failed."),
    });
  },
  setWireComposerMode: (wireComposerMode) => set({ wireComposerMode, wireFirstSocketFqn: null, wireStatusMsg: wireComposerMode ? "Click source socket in 3D view…" : "" }),
  setWireRouteKind: (wireRouteKind) => set({ wireRouteKind }),
  setWireStatusMsg: (wireStatusMsg) => set({ wireStatusMsg }),
  setInspectedNodeId: (inspectedNodeId) => set({ inspectedNodeId }),
  addNode: (kind) => { const cur = get().scene; if (!cur) return null; const id = makeId(kind, new Set(cur.nodes.map((n) => n.id))), matId = cur.materials[0]?.id; const gd: Record<string, Record<string, unknown>> = { box: { width: 1, height: 1, depth: 1 }, cylinder: { radius: 0.35, height: 1.5 }, capsule: { radius: 1, length: 2.8 }, plate: { width: 0.14, height: 1.4, depth: 1.4 }, torus: { radius: 0.7, tube: 0.16 }, tube: { radius: 0.2, corner_mode: "fillet_elbow", bend_radius: 0.55, tubular_segments: 64, closed: false, points: [[-2, -0.5, 0], [-0.4, -0.5, 0], [-0.4, 1, 0], [1.8, 1, 0]] }, coil: { radius: 0.22, height: 0.75, turns: 5 }, mesh_grid: { width: 0.6, height: 1, depth: 1.2 }, fluid_volume: { width: 2.4, max_height: 1.8, depth: 1.6 }, revolve_profile: { segments: 36, profile: [[0.25, -1.2], [0.9, 0], [0.9, 1.1], [0.4, 1.1]] }, extrude_profile: { depth: 0.2, bevel: 0.02, shape: [[-0.8, -0.6], [0.8, -0.6], [0.8, 0.6], [-0.8, 0.6]] }, group: {} }; get().commitSceneMutation((d) => { d.nodes.push({ id, parent_id: null, name: `${kind.replace("_", " ")} ${id.split("_").pop()}`, kind, material_id: kind === "group" ? undefined : matId, position: kind === "tube" ? [0, 0, 0] : [0, 0.4, 0], rotation_deg: kind === "capsule" ? [0, 0, 90] : [0, 0, 0], scale: [1, 1, 1], visible: true, clippable: kind === "capsule" || kind === "revolve_profile", geom: gd[kind] ?? {} }); }); set({ selectedNodeId: id, selectedWaypointIndex: null, selectedCamWp: null }); return id; },
  duplicateNode: (id) => { const cur = get().scene, src = cur?.nodes.find((n) => n.id === id); if (!cur || !src) return; const nid = makeId(src.kind, new Set(cur.nodes.map((n) => n.id))), cp: NodeSpec = JSON.parse(JSON.stringify(src)); cp.id = nid; cp.name = `${src.name} copy`; cp.position = [r3(src.position[0] + 0.5), r3(src.position[1] + 0.3), src.position[2]]; get().commitSceneMutation((d) => { d.nodes.push(cp); }); set({ selectedNodeId: nid }); },
  deleteNode: (id) => { get().executeMacroOperation({ op: "delete_node", id }); },
  updateCutaway: (patch) => { get().executeMacroOperation({ op: "set_cutaway", patch }); },
  updateLighting: (patch) => { get().executeMacroOperation({ op: "set_lighting", patch }); },
  addJoint: (joint) => { get().executeMacroOperation({ op: "upsert_joint", joint }); },
  updateJoint: (id, patch) => { const cur = get().scene?.joints?.find((x) => x.id === id); if (!cur) return; get().executeMacroOperation({ op: "upsert_joint", joint: { ...cur, ...patch } as KinematicJointSpec }); },
  deleteJoint: (id) => { get().executeMacroOperation({ op: "delete_joint", id }); },
  updateNode: (id, patch) => { get().executeMacroOperation({ op: "patch_node", id, patch }); },
  updateNodeGeom: (id, gp) => { get().executeMacroOperation({ op: "patch_node", id, geom_patch: gp }); },
  setNodeParent: (id, pid) => { if (pid === id) return; get().commitSceneMutation((d) => { const t = d.nodes.find((n) => n.id === id); if (!t) return; let c = pid; while (c) { if (c === id) return; c = d.nodes.find((n) => n.id === c)?.parent_id ?? null; } t.parent_id = pid; }); },
  setTubeWaypoint: (nid, i, pos) => { get().commitSceneMutation((d) => { const n = d.nodes.find((x) => x.id === nid); if (!n || n.kind !== "tube") return; const pts = [...(n.geom?.points as Vec3[] ?? [])]; if (i >= 0 && i < pts.length) { pts[i] = [r3(pos[0]), r3(pos[1]), r3(pos[2])]; n.geom = { ...(n.geom ?? {}), points: pts }; } }); },
  appendTubeWaypoint: (nid) => { get().commitSceneMutation((d) => { const n = d.nodes.find((x) => x.id === nid); if (!n || n.kind !== "tube") return; const pts = [...(n.geom?.points as Vec3[] ?? [[-1, 0, 0], [1, 0, 0]])], l = pts[pts.length - 1], p = pts[pts.length - 2] ?? [l[0] - 1, l[1], l[2]], len = Math.hypot(l[0] - p[0], l[1] - p[1], l[2] - p[2]) || 1; pts.push([r3(l[0] + ((l[0] - p[0]) / len) * 1.2), r3(l[1] + ((l[1] - p[1]) / len) * 1.2), r3(l[2] + ((l[2] - p[2]) / len) * 1.2)]); n.geom = { ...(n.geom ?? {}), points: pts }; }); },
  insertTubeMidpoint: (nid, ai) => { get().commitSceneMutation((d) => { const n = d.nodes.find((x) => x.id === nid); if (!n || n.kind !== "tube") return; const pts = [...(n.geom?.points as Vec3[] ?? [])]; if (ai >= 0 && ai + 1 < pts.length) { const a = pts[ai], b = pts[ai + 1]; pts.splice(ai + 1, 0, [r3((a[0] + b[0]) * 0.5), r3((a[1] + b[1]) * 0.5), r3((a[2] + b[2]) * 0.5)]); n.geom = { ...(n.geom ?? {}), points: pts }; } }); },
  deleteTubeWaypoint: (nid, i) => { get().commitSceneMutation((d) => { const n = d.nodes.find((x) => x.id === nid); if (!n || n.kind !== "tube") return; const pts = [...(n.geom?.points as Vec3[] ?? [])]; if (pts.length > 2 && i >= 0 && i < pts.length) { pts.splice(i, 1); n.geom = { ...(n.geom ?? {}), points: pts }; } }); set({ selectedWaypointIndex: null }); },
  setCameraPathMode: (mode) => { get().commitSceneMutation((d) => { d.camera.path_mode = mode; }); },
  setCameraTrackWaypoint: (kind, idx, pos) => { const tn = kind === "position" ? "camera.position" : "camera.target", rv: Vec3 = [r3(pos[0]), r3(pos[1]), r3(pos[2])]; get().commitSceneMutation((d) => { const tr = d.timeline.tracks.find((t) => t.target === tn); if (tr?.keyframes[idx]) tr.keyframes[idx].v = rv; }); },
  applyStoryboardPreset: (preset) => { const cur = get().scene; if (!cur) return; const shots = buildStoryboardPreset(cur, preset); get().commitSceneMutation((d) => { d.camera.path_mode = "catmull_rom_spline"; d.storyboard = shots; const c = compileStoryboardToTracks(shots, d.timeline.tracks, d.solver.loop); d.timeline.tracks = c.tracks; d.solver.duration_s = Math.max(d.solver.duration_s, c.maxDuration); }); set({ cameraMode: "authored", showCameraPath: true }); },
  captureShotFromView: (pos, tgt) => { const cur = get().scene; if (!cur) return null; const ex = cur.storyboard ?? [], id = makeId("shot", new Set(ex.map((s) => s.id))), le = ex[ex.length - 1]?.end_s ?? 0; get().commitSceneMutation((d) => { d.storyboard = [...(d.storyboard ?? []), { id, title: `Shot ${ex.length + 1}`, caption: "Custom view.", start_s: r3(le), end_s: r3(le + 3), camera_position: [r3(pos[0]), r3(pos[1]), r3(pos[2])], camera_target: [r3(tgt[0]), r3(tgt[1]), r3(tgt[2])], fov_deg: cur.camera.fov_deg, ease: "ease_in_out_cubic", explode_factor: 0 }]; const c = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop); d.timeline.tracks = c.tracks; d.solver.duration_s = Math.max(d.solver.duration_s, c.maxDuration); }); return id; },
  updateStoryboardShot: (id, patch) => { get().commitSceneMutation((d) => { const sh = (d.storyboard ?? []).find((s) => s.id === id); if (sh) Object.assign(sh, patch); }); },
  updateShotPoseFromView: (id, pos, tgt) => { get().commitSceneMutation((d) => { const sh = (d.storyboard ?? []).find((s) => s.id === id); if (!sh) return; sh.camera_position = [r3(pos[0]), r3(pos[1]), r3(pos[2])]; sh.camera_target = [r3(tgt[0]), r3(tgt[1]), r3(tgt[2])]; if (d.storyboard) d.timeline.tracks = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop).tracks; }); },
  reorderStoryboardShot: (id, delta) => { get().commitSceneMutation((d) => { const l = [...(d.storyboard ?? [])], i = l.findIndex((s) => s.id === id), ni = i + delta; if (i < 0 || ni < 0 || ni >= l.length) return; const [it] = l.splice(i, 1); l.splice(ni, 0, it); let t = 0; for (const s of l) { const du = Math.max(0.5, r3(s.end_s - s.start_s)); s.start_s = r3(t); s.end_s = r3(t + du); t = s.end_s; } d.storyboard = l; d.timeline.tracks = compileStoryboardToTracks(l, d.timeline.tracks, d.solver.loop).tracks; }); },
  duplicateStoryboardShot: (id) => { const cur = get().scene, src = (cur?.storyboard ?? []).find((s) => s.id === id); if (!cur || !src) return; const ex = cur.storyboard ?? [], nid = makeId("shot", new Set(ex.map((s) => s.id))), le = ex[ex.length - 1]?.end_s ?? 0, du = Math.max(1, r3(src.end_s - src.start_s)); get().commitSceneMutation((d) => { d.storyboard = [...(d.storyboard ?? []), { ...JSON.parse(JSON.stringify(src)), id: nid, title: `${src.title} copy`, start_s: r3(le), end_s: r3(le + du) }]; d.timeline.tracks = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop).tracks; }); },
  deleteStoryboardShot: (id) => { get().commitSceneMutation((d) => { d.storyboard = (d.storyboard ?? []).filter((s) => s.id !== id); d.timeline.tracks = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop).tracks; }); },
  syncStoryboardToTracks: () => { get().commitSceneMutation((d) => { if (!d.storyboard?.length) return; const c = compileStoryboardToTracks(d.storyboard, d.timeline.tracks, d.solver.loop); d.timeline.tracks = c.tracks; d.solver.duration_s = Math.max(d.solver.duration_s, c.maxDuration); }); },
  addMaterial: (tpl) => { const cur = get().scene; if (!cur) return null; const id = makeId(tpl?.preset ?? "mat", new Set(cur.materials.map((m) => m.id))); get().commitSceneMutation((d) => { d.materials.push({ id, preset: tpl?.preset ?? "steel", color: tpl?.color ?? "#64748b", emissive: tpl?.emissive, metalness: tpl?.metalness ?? 0.6, roughness: tpl?.roughness ?? 0.35, opacity: tpl?.opacity ?? 1, wave_amp: tpl?.wave_amp, wave_speed: tpl?.wave_speed, flow_stripe: tpl?.flow_stripe, flow_speed: tpl?.flow_speed, flow_color: tpl?.flow_color, hatch_pattern: tpl?.hatch_pattern, edge_outline: tpl?.edge_outline }); }); set({ selectedMaterialId: id }); return id; },
  duplicateMaterial: (id) => { const cur = get().scene, src = cur?.materials.find((m) => m.id === id); if (!cur || !src) return null; const nid = makeId(src.preset, new Set(cur.materials.map((m) => m.id))); get().commitSceneMutation((d) => { d.materials.push({ ...JSON.parse(JSON.stringify(src)), id: nid }); }); set({ selectedMaterialId: nid }); return nid; },
  updateMaterial: (id, patch) => { const m = get().scene?.materials.find((x) => x.id === id); if (!m) return; get().executeMacroOperation({ op: "upsert_material", material: { ...m, ...patch } }); },
  deleteMaterial: (id) => { const cur = get().scene; if (!cur) return { ok: false, reason: "No scene." }; const refs = cur.nodes.filter((n) => n.material_id === id); if (refs.length) return { ok: false, reason: `Used by ${refs.length} node(s).` }; get().executeMacroOperation({ op: "delete_material", id }); set({ selectedMaterialId: get().scene?.materials[0]?.id ?? null }); return { ok: true }; },
  addEmitter: () => { const cur = get().scene; if (!cur) return; const id = makeId("emitter", new Set(cur.emitters.map((e) => e.id))); get().executeMacroOperation({ op: "upsert_emitter", emitter: { id, origin: [-2, 0.2, 0], jitter: [0.05, 0.08, 0.08], direction: [1, 0, 0], spread_deg: 16, speed_min: 1.5, speed_max: 2.5, rate_per_s: 35, life_s: 2, size: 0.08, phase_id: Math.min(7, cur.emitters.length), color: "#38bdf8", gravity: [0, -0.8, 0], drag: 0.15 } }); },
  deleteEmitter: (id) => { get().executeMacroOperation({ op: "delete_emitter", id }); },
  addAnnotation: (kind) => { const cur = get().scene; if (!cur) return; const id = makeId(kind, new Set(cur.annotations.map((a) => a.id))); get().executeMacroOperation({ op: "upsert_annotation", annotation: kind === "pid_link" ? { id, kind, text: "PT", anchor: [0, 1.2, 0], anchor_end: [1, 1.8, 0] } : { id, kind, text: "NEW TAG", anchor: [0, 1, 0], offset_px: [0, -30] } }); },
  deleteAnnotation: (id) => { get().executeMacroOperation({ op: "delete_annotation", id }); },
  registerImportedAsset: (asset, bbox) => { const cur = get().scene; if (!cur) return null; const nid = makeId(asset.format, new Set(cur.nodes.map((n) => n.id))), mid = cur.materials[0]?.id, pos: Vec3 = bbox ? [r3(-bbox[0]), r3(-bbox[1]), r3(-bbox[2])] : [0, 0, 0]; get().commitSceneMutation((d) => { d.imported_assets = d.imported_assets ?? []; if (!d.imported_assets.some((a) => a.id === asset.id)) d.imported_assets.push(asset); d.nodes.push({ id: nid, parent_id: null, name: asset.source_filename, kind: "imported_mesh", asset_id: asset.id, material_id: mid, position: pos, rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true }); }); set({ selectedNodeId: nid }); return nid; },
  registerImportedSubtree: (asset, sub, rep = false, autoCamera) => {
    if (rep && sub.fullScene) {
      const loaded = autoCamera && !sub.fullScene.storyboard?.length
        ? { ...sub.fullScene, camera: { ...sub.fullScene.camera, position: autoCamera.position, target: autoCamera.target } }
        : sub.fullScene;
      if (!get().loadSceneObject(loaded)) return null;
      set({ selectedNodeId: sub.rootGroupId });
      return sub.rootGroupId;
    }
    const cur = get().scene; if (!cur) return null;
    if (!rep) {
      // Never silently redirect the imported network to existing ids.
      const checkIds = (key: string, existing: { id: string }[] = [], incoming: { id: string }[] = []) => {
        const ids = new Set(existing.map(x => x.id));
        for (const item of incoming) {
          if (ids.has(item.id)) return { path: key, message: "Import conflicts with id " + item.id + ". Rename it or replace the scene." };
          ids.add(item.id);
        }
      };
      const conflict = checkIds("nodes", cur.nodes, sub.nodes)
        ?? checkIds("params", cur.params, sub.params)
        ?? checkIds("rules", cur.rules, sub.rules)
        ?? checkIds("joints", cur.joints, sub.joints)
        ?? checkIds("sim_network.compartments", cur.sim_network?.compartments, sub.sim_network?.compartments)
        ?? checkIds("sim_network.links", cur.sim_network?.links, sub.sim_network?.links)
        ?? checkIds("scenarios", cur.scenarios, sub.scenarios);
      if (conflict) { set({ issues: [conflict] }); return null; }
    }
    get().commitSceneMutation((d) => {
      d.imported_assets = d.imported_assets ?? [];
      if (!d.imported_assets.some((a) => a.id === asset.id)) d.imported_assets.push(asset);
      const em = new Set(d.materials.map((m) => m.id));
      for (const m of sub.materials) if (!em.has(m.id)) { d.materials.push(m); em.add(m.id); }
      if (sub.params?.length) { const ep = new Set(d.params.map((p) => p.id)); for (const p of sub.params) if (!ep.has(p.id)) { d.params.push(p); ep.add(p.id); } }
      if (sub.rules?.length) { const er = new Set(d.rules.map((r) => r.id)); for (const r of sub.rules) if (!er.has(r.id)) { d.rules.push(r); er.add(r.id); } }
      if (sub.joints?.length) { d.joints = d.joints ?? []; const ej = new Set(d.joints.map((j) => j.id)); for (const j of sub.joints) if (!ej.has(j.id)) { d.joints.push(j); ej.add(j.id); } }
      if (sub.sim_network) {
        const current = rep ? undefined : d.sim_network;
        d.sim_network = {
          compartments: [...(current?.compartments ?? []), ...sub.sim_network.compartments],
          links: [...(current?.links ?? []), ...sub.sim_network.links],
        };
      }
      if (sub.scenarios?.length) d.scenarios = [...(rep ? [] : d.scenarios ?? []), ...sub.scenarios];
      if (autoCamera) { d.camera.position = autoCamera.position; d.camera.target = autoCamera.target; }
      if (rep) {
        d.nodes = [...sub.nodes]; d.annotations = [...sub.annotations]; d.emitters = []; d.timeline.tracks = []; d.storyboard = [];
        d.title = asset.source_filename.replace(/\.(uxml|xml|dxf|ifc)$/i, "");
      } else {
        const en = new Set(d.nodes.map((n) => n.id)); for (const n of sub.nodes) if (!en.has(n.id)) { d.nodes.push(n); en.add(n.id); }
        const ea = new Set(d.annotations.map((a) => a.id)); for (const a of sub.annotations) if (!ea.has(a.id)) { d.annotations.push(a); ea.add(a.id); }
      }
    });
    if (get().scene === cur) return null;
    set({ selectedNodeId: sub.rootGroupId });
    return sub.rootGroupId;
  },
  applyDirectorOverlay: (ov) => { const cur = get().scene; if (!cur) return { ok: false, addedCallouts: 0 }; let added = 0; get().commitSceneMutation((d) => { if (ov.cutaway_axis) { d.cutaway.enabled = true; d.cutaway.axis = ov.cutaway_axis; } if (Array.isArray(ov.callouts)) { const ex = new Set(d.annotations.map((a) => a.id)); for (const co of ov.callouts) { const tn = d.nodes.find((n) => n.id === co.node_id); if (!tn) continue; const id = makeId("dir_lbl", ex); ex.add(id); d.annotations.push({ id, kind: "label", text: co.text, subtext: co.subtext, anchor: [...tn.position] as Vec3, offset_px: [0, -32] }); added++; } } if (ov.storyboard_preset) { const s = buildStoryboardPreset(d, ov.storyboard_preset); d.camera.path_mode = "catmull_rom_spline"; d.storyboard = s; d.timeline.tracks = compileStoryboardToTracks(s, d.timeline.tracks, d.solver.loop).tracks; } }); return { ok: true, addedCallouts: added }; },
  addTrack: (target, vt, iv) => { const cur = get().scene; if (!cur) return null; const ex = cur.timeline.tracks.find((t) => t.target === target); if (ex) return ex.id; const id = makeId("track", new Set(cur.timeline.tracks.map((t) => t.id))); get().commitSceneMutation((d) => { d.timeline.tracks.push({ id, target, value_type: vt, keyframes: [{ t: 0, v: iv, ease: "linear" }] }); }); return id; },
  deleteTrack: (tid) => { get().executeMacroOperation({ op: "delete_track", id_or_target: tid }); if (get().selectedKf?.trackId === tid) set({ selectedKf: null }); },
  upsertKeyframe: (tid, tS, val, ease = "ease_in_out_cubic") => { const t = Math.max(0, r3(tS)); get().commitSceneMutation((d) => { const tr = d.timeline.tracks.find((x) => x.id === tid); if (!tr) return; const h = tr.keyframes.findIndex((kf) => Math.abs(kf.t - t) < 0.02); if (h >= 0) tr.keyframes[h] = { t: tr.keyframes[h].t, v: val, ease }; else { tr.keyframes.push({ t, v: val, ease }); tr.keyframes.sort((a, b) => a.t - b.t); } }); },
  moveKeyframe: (tid, kfi, nt) => { const cur = get().scene; if (!cur) return; const t = Math.max(0, Math.min(cur.solver.duration_s, r3(nt))); let fi = kfi; get().commitSceneMutation((d) => { const tr = d.timeline.tracks.find((x) => x.id === tid); if (!tr?.keyframes[kfi]) return; tr.keyframes[kfi].t = t; const m = tr.keyframes[kfi]; tr.keyframes.sort((a, b) => a.t - b.t); fi = tr.keyframes.indexOf(m); }); set({ selectedKf: { trackId: tid, index: fi } }); },
  updateKeyframe: (tid, kfi, p) => { get().commitSceneMutation((d) => { const tr = d.timeline.tracks.find((x) => x.id === tid); if (!tr?.keyframes[kfi]) return; Object.assign(tr.keyframes[kfi], p); tr.keyframes.sort((a, b) => a.t - b.t); }); },
  deleteKeyframe: (tid, kfi) => { get().commitSceneMutation((d) => { const tr = d.timeline.tracks.find((x) => x.id === tid); if (tr && tr.keyframes.length > 1) tr.keyframes.splice(kfi, 1); }); set({ selectedKf: null }); },
  captureCameraKeyframes: (tS, pos, tgt) => { const pid = get().addTrack("camera.position", "vec3", pos.map(r3) as Vec3), tid = get().addTrack("camera.target", "vec3", tgt.map(r3) as Vec3); if (pid) get().upsertKeyframe(pid, tS, pos.map(r3) as Vec3); if (tid) get().upsertKeyframe(tid, tS, tgt.map(r3) as Vec3); },
  captureNodeKeyframe: (nid, field, tS) => { const n = get().scene?.nodes.find((x) => x.id === nid); if (!n) return; const val = (field === "position" ? n.position : field === "rotation_deg" ? n.rotation_deg : n.scale).map(r3) as Vec3, tid = get().addTrack(`node.${nid}.${field}`, "vec3", val); if (tid) get().upsertKeyframe(tid, tS, val); },
  captureExplodeKeyframe: (tS, f) => { const c = Math.max(0, Math.min(1, r3(f))), tid = get().addTrack("assembly.explode", "scalar", c); if (tid) get().upsertKeyframe(tid, tS, c); },
  captureCutawayBoxKeyframe: (tS) => { const cur = get().scene; if (!cur) return; const bMin: Vec3 = (cur.cutaway.box_min ?? [-6, -2, -5]).map(r3) as Vec3, bMax: Vec3 = (cur.cutaway.box_max ?? [6, 9, 2.5]).map(r3) as Vec3; const t1 = get().addTrack("cutaway.box_min", "vec3", bMin), t2 = get().addTrack("cutaway.box_max", "vec3", bMax); if (t1) get().upsertKeyframe(t1, tS, bMin); if (t2) get().upsertKeyframe(t2, tS, bMax); },
  captureSunKeyframe: (tS) => { const cur = get().scene; if (!cur) return; const az = r3(cur.lighting?.sun_azimuth_deg ?? 42), el = r3(cur.lighting?.sun_elevation_deg ?? 52); const t1 = get().addTrack("lighting.sun_azimuth_deg", "scalar", az), t2 = get().addTrack("lighting.sun_elevation_deg", "scalar", el); if (t1) get().upsertKeyframe(t1, tS, az); if (t2) get().upsertKeyframe(t2, tS, el); },
  setFrame: (frame, backend) => set({ frame, backend }), setPlaying: (playing) => set({ playing }), setSpeed: (speed) => set({ speed }), setActiveShell: (activeShell) => set({ activeShell }), setCameraMode: (cameraMode) => set({ cameraMode }), setShowCameraPath: (showCameraPath) => set({ showCameraPath }), setShowSocketGizmos: (showSocketGizmos) => set({ showSocketGizmos }), setShowJointGizmos: (showJointGizmos) => set({ showJointGizmos }), setShowCaptions: (showCaptions) => set({ showCaptions }), setTransformMode: (transformMode) => set({ transformMode }), setSnapToGrid: (snapToGrid) => set({ snapToGrid }), setSnapStep: (snapStep) => set({ snapStep }), setCutawayOffset: (cutawayOffset) => set({ cutawayOffset }), setCutawayCapFill: (cutawayCapFill) => set({ cutawayCapFill }), setCutawayCapHatch: (cutawayCapHatch) => set({ cutawayCapHatch }), setCutawayCapColor: (cutawayCapColor) => set({ cutawayCapColor }), setExplodeOverride: (explodeOverride) => set({ explodeOverride }), setShowLabels: (showLabels) => set({ showLabels }), setAudioEnabled: (audioEnabled) => set({ audioEnabled }), setShowTimelineEditor: (showTimelineEditor) => set({ showTimelineEditor }),
  setShowDynamicTable: (showDynamicTable) => set({ showDynamicTable }), setTableEntityTab: (tableEntityTab) => set({ tableEntityTab }), setTableFilterText: (tableFilterText) => set({ tableFilterText }),
  openDynamicTable: (tab, filter) => set((st) => ({ showDynamicTable: true, tableEntityTab: tab ?? st.tableEntityTab, tableFilterText: filter !== undefined ? filter : st.tableFilterText })),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }), setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId, selectedWaypointIndex: null, selectedCamWp: null }), setSelectedWaypointIndex: (selectedWaypointIndex) => set({ selectedWaypointIndex, selectedCamWp: null }), setSelectedCamWp: (selectedCamWp) => set({ selectedCamWp, selectedWaypointIndex: null }), setSelectedSocketFqn: (selectedSocketFqn) => set({ selectedSocketFqn }), setSelectedMaterialId: (selectedMaterialId) => set({ selectedMaterialId }), setSelectedKf: (selectedKf) => set({ selectedKf }), setProjectedAnchors: (projectedAnchors) => set({ projectedAnchors }),
}));
