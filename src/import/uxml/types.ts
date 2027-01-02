import type {
  AnnotationSpec, AudioCueSpec, ColliderSpec, CutawaySpec, EmitterSpec, ImportedAssetSpec,
  KinematicJointSpec, LengthUnit, LightingSpec, MaterialSpec, NodeBindingsSpec, NodeSpec,
  ParamSpec, RuleSpec, SceneIr, SimCompartmentSpec, SimFlowLinkSpec, SimNetworkSpec,
  SimScenarioSpec, StoryboardShotSpec, TrackSpec, Vec3,
} from "../../contracts/ir";
import type { StoryboardPresetId } from "../../camera/storyboardPresets";
import type { ImportDiagnostic } from "../types";

export interface UxmlPoint3D { x: number; y: number; z: number; }
export interface UxmlAnchor { id: string; componentId: string; role: string; point: UxmlPoint3D | null; nodeNumber?: string; nodeLabel?: string; confidence?: string; }
export interface UxmlPort { id: string; componentId: string; anchorId: string; role: string; point: UxmlPoint3D | null; bore: number | null; branchBore?: number | null; connectedPortId?: string | null; connectsTo?: string; }
export interface UxmlSegment { id: string; componentId: string; type: string; startAnchorId?: string; endAnchorId?: string; supportAnchorId?: string; bore?: number | null; length?: number | null; lengthUnit?: string; }
export interface UxmlRestraint { kind: string; direction?: string; cosines?: Vec3; gapMm?: number; stiffnessNPerMm?: number; friction?: number; frame?: string; unilateral?: boolean; }
export interface UxmlSupport { id: string; componentId: string; type: string; skey?: string; supportAnchorId?: string; hostComponentId?: string; restraints?: UxmlRestraint[]; }
export interface UxmlPipeline { id: string; pipelineRef: string; lineKey?: string; lineNo?: string; spec?: string; area?: string; system?: string; rawAttributes?: Record<string, unknown>; }
export interface UxmlComponent { id: string; sourceRefs?: string[]; type: string; normalizedType?: string; pipelineRef?: string; lineKey?: string; refNo?: string; name?: string; bore?: number | null; branchBore?: number | null; boreUnit?: string; sizeRaw?: string; skey?: string; ca?: Record<string, unknown>; rawAttributes?: Record<string, unknown>; normalized?: Record<string, unknown>; derived?: Record<string, unknown>; anchorIds?: string[]; portIds?: string[]; segmentIds?: string[]; supportId?: string; confidence?: string; diagnostics?: { severity?: string; code?: string; message?: string }[]; }
export interface UxmlAnimationHints { cutaway_axis?: "x" | "y" | "z"; flow_lines?: { line_no: string; direction?: "forward" | "reverse"; speed?: number; color?: string }[]; storyboard_preset?: StoryboardPresetId; callouts?: { target: string; text: string; subtext?: string }[]; }

/** Phase E7: Non-duplicating binding overlay connecting studio simulation to UXML <Components> by ID. */
export interface UxmlComponentBinding {
  targetKind: "componentId" | "pipelineRef" | "assemblyId" | "nodeId";
  targetId: string;
  bindings: NodeBindingsSpec;
  explode_vector?: Vec3;
  clip_mask?: number;
  clippable?: boolean;
  material_id?: string;
  hide?: boolean;
  remove?: boolean;
}

export interface UxmlAdapterGraph {
  schemaVersion: string;
  profile: string;
  header: Record<string, unknown>;
  sources: Record<string, unknown>[];
  mappings: Record<string, unknown>[];
  units: {
    coordinates?: string; bore?: string; length?: string; weight?: string;
    pressure?: string; temperature?: string; rotation?: string; time?: string;
    upAxis?: "Z_UP" | "Y_UP";
  };
  pipelines: UxmlPipeline[];
  components: UxmlComponent[];
  anchors: UxmlAnchor[];
  ports: UxmlPort[];
  segments: UxmlSegment[];
  supports: UxmlSupport[];
  topologyHints: Record<string, unknown>[];
  rayEvidence: Record<string, unknown>[];
  lossContract: Record<string, unknown>[];
  diagnostics: Record<string, unknown>[];
  adapter: { name?: string; version?: string; animationHints?: UxmlAnimationHints; [k: string]: unknown };
  // Phase E7: Optional UXML-STUDIO-FULL extensions (100% backward compatible with uxml-topology-v1)
  solver?: SceneIr["solver"];
  camera?: SceneIr["camera"];
  cutaway?: CutawaySpec;
  lighting?: LightingSpec;
  materials?: MaterialSpec[];
  importedAssets?: ImportedAssetSpec[];
  sceneNodes?: NodeSpec[];
  componentBindings?: UxmlComponentBinding[];
  params?: ParamSpec[];
  rules?: RuleSpec[];
  joints?: KinematicJointSpec[];
  simCompartments?: SimCompartmentSpec[];
  simLinks?: SimFlowLinkSpec[];
  scenarios?: SimScenarioSpec[];
  emitters?: EmitterSpec[];
  colliders?: ColliderSpec[];
  annotations?: AnnotationSpec[];
  audioCues?: AudioCueSpec[];
  storyboard?: StoryboardShotSpec[];
  timelineTracks?: TrackSpec[];
  macroAssembly?: Record<string, unknown>;
  packExtensions?: Record<string, unknown>;
}

export type CardinalDir = "+X" | "-X" | "+Y" | "-Y" | "+Z" | "-Z";
export interface BlueprintNozzle { id: string; role?: string; station_frac: number; clock_deg: number; od_mm: number; projection_mm: number; }
export interface BlueprintInternal { id: string; kind: "BAFFLE" | "WEIR" | "MIST_PAD" | "FLUID_ZONE" | "TUBE_BUNDLE"; station_frac?: number; from_frac?: number; to_frac?: number; height_frac?: number; fill_frac?: number; color?: string; }
export interface BlueprintEquipment { id: string; name?: string; kind: "VESSEL_HORIZONTAL" | "VESSEL_VERTICAL" | "PUMP_CENTRIFUGAL" | "HEAT_EXCHANGER" | "SKID_BOX"; origin: Vec3; axis?: CardinalDir; od_mm: number; tan_to_tan_mm: number; cutaway?: boolean; color?: string; nozzles?: BlueprintNozzle[]; internals?: BlueprintInternal[]; }
export interface BlueprintInlineItem { id?: string; kind: "FLANGE" | "BLIND_FLANGE" | "GASKET" | "VALVE" | "REDUCER_CONCENTRIC" | "REDUCER_ECCENTRIC" | "TEE" | "OLET" | "CAP" | "SUPPORT"; at_leg: number; offset_mm: number; length_mm?: number; new_od_mm?: number; branch_od_mm?: number; branch_dir?: CardinalDir; branch_len_mm?: number; actuator_axis?: CardinalDir; support_kind?: "ANCHOR" | "REST" | "GUIDE" | "LINESTOP" | "REST_GUIDE" | "SPRING"; eccentric_flat?: "BOTTOM" | "TOP"; label?: string; }
export interface BlueprintRouteLeg { dir: CardinalDir | Vec3; len_mm: number; }
export interface BlueprintRoute { line_no: string; spec?: string; od_mm: number; wall_mm?: number; bend_radius_mm?: number; start_at?: string | Vec3; color?: string; legs: BlueprintRouteLeg[]; inline_items?: BlueprintInlineItem[]; }
export interface UxmlBlueprintIntentV1 { schema_version: "uxml-blueprint-intent-v1"; provenance: "AI_BLUEPRINT_ILLUSTRATIVE" | "USER_AUTHORED"; title: string; description?: string; units: { length: LengthUnit; bore: "mm" | "in"; pressure?: string; temperature?: string }; equipment?: BlueprintEquipment[]; routes?: BlueprintRoute[]; animation_hints?: UxmlAnimationHints; }
export interface UxmlImportLayers { pipesAndElbows: boolean; fittings: boolean; valves: boolean; supports: boolean; equipment: boolean; unknownProxies: boolean; chainFlowSplines: boolean; generateAnnotations: boolean; applyAnimationHints: boolean; insulationCladding?: boolean; autoSynthesizeSim?: boolean; }
export const DEFAULT_UXML_LAYERS: UxmlImportLayers = { pipesAndElbows: true, fittings: true, valves: true, supports: true, equipment: true, unknownProxies: true, chainFlowSplines: false, generateAnnotations: true, applyAnimationHints: true, insulationCladding: true, autoSynthesizeSim: true };

export interface UxmlSubtreePayload {
  rootGroupId: string;
  materials: MaterialSpec[];
  nodes: NodeSpec[];
  annotations: AnnotationSpec[];
  params?: ParamSpec[];
  rules?: RuleSpec[];
  joints?: KinematicJointSpec[];
  sim_network?: SimNetworkSpec;
  scenarios?: SimScenarioSpec[];
  storyboardPreset?: StoryboardPresetId;
  cutawayAxis?: "x" | "y" | "z";
  entityCounts: Record<string, number>;
  plantCentroidSourceUnits: Vec3;
  connectedGroups: number;
  /** Populated when importing a UXML-STUDIO-FULL file or auto-synthesized full scene */
  fullScene?: SceneIr;
  preservedTopology?: UxmlAdapterGraph;
}

export type UxmlCompileResult = { ok: true; graph: UxmlAdapterGraph; xml: string; diagnostics: ImportDiagnostic[]; counts: Record<string, number> } | { ok: false; diagnostics: ImportDiagnostic[] };
export type UxmlImportResult = { ok: true; asset: ImportedAssetSpec; subtree: UxmlSubtreePayload; diagnostics: ImportDiagnostic[] } | { ok: false; needsUnitOverride?: boolean; diagnostics: ImportDiagnostic[] };
