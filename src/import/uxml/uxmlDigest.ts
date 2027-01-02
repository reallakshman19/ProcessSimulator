import type {
  AnnotationSpec, AudioCueSpec, ColliderSpec, CutawaySpec, EmitterSpec, KinematicJointSpec,
  LightingSpec, MaterialSpec, NodeSpec, ParamSpec, RuleSpec, SceneIr, SimCompartmentSpec,
  SimFlowLinkSpec, SimScenarioSpec, StoryboardShotSpec, TrackSpec,
} from "../../contracts/ir";
import { validateMathExpr } from "../../macros/exprEval";
import type { ImportDiagnostic } from "../types";
import type { UxmlAdapterGraph, UxmlComponentBinding } from "./types";
import { parseUxmlXml } from "./uxmlReader";
import { toUxmlXml } from "./uxmlWriter";
import { mergeOverlay } from "./mergeOverlay.mjs";

export interface UxmlPipelineDigest {
  pipelineRef: string;
  fluid?: string;
  temperatureC?: number;
  pressureKPa?: number;
  pipingClass?: string;
  material?: string;
  insulationSpec?: string;
  insulationThicknessMm?: number;
  componentCount: number;
  pipeCount: number;
  valveIds: string[];
  teeIds: string[];
  oletIds: string[];
  supportIds: string[];
}

export interface UxmlTopologyDigest {
  schema_version: "uxml-topology-digest-v1";
  sourceProfile: string;
  upAxis: "Z_UP" | "Y_UP";
  units: UxmlAdapterGraph["units"];
  totalComponents: number;
  pipelines: UxmlPipelineDigest[];
  interactiveComponents: {
    id: string;
    type: string;
    subtype?: string;
    pipelineRef?: string;
    size?: string;
    assemblyId?: string;
    restraints?: string;
  }[];
  connections: { from: string; to: string; kind: string }[];
}

/**
 * Compact AI-authored simulation & presentation overlay targeting an existing uploaded UXML
 * without touching a single millimeter coordinate, anchor, or catalogue record.
 */
export interface UxmlSimOverlayV1 {
  schema_version: "uxml-sim-overlay-v1";
  title?: string;
  description?: string;
  scope_notice?: string;
  preserve_origin?: boolean;
  duration_s?: number;
  solver?: Partial<SceneIr["solver"]>;
  lighting?: LightingSpec;
  cutaway?: Partial<CutawaySpec>;
  camera?: Partial<SceneIr["camera"]>;
  materials?: MaterialSpec[];
  extra_nodes?: NodeSpec[];
  params: ParamSpec[];
  rules?: RuleSpec[];
  joints?: KinematicJointSpec[];
  sim_compartments?: SimCompartmentSpec[];
  sim_links?: SimFlowLinkSpec[];
  component_bindings?: UxmlComponentBinding[];
  scenarios?: SimScenarioSpec[];
  emitters?: EmitterSpec[];
  colliders?: ColliderSpec[];
  annotations?: AnnotationSpec[];
  audio_cues?: AudioCueSpec[];
  storyboard?: StoryboardShotSpec[];
  timeline_tracks?: TrackSpec[];
}

function readNum(obj: Record<string, unknown> | undefined, ...keys: string[]): number | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return undefined;
}

/**
 * Compresses a large CEG/piping UXML file (often 100-500 KB) into a ~2 KB AI-friendly topology digest
 * containing exact pipelineRefs, temperatures, pressures, valves, tees, olets, supports, and links.
 */
export function extractUxmlTopologyDigest(xmlOrGraph: string | UxmlAdapterGraph): { ok: true; digest: UxmlTopologyDigest; graph: UxmlAdapterGraph } | { ok: false; diagnostics: ImportDiagnostic[] } {
  let graph: UxmlAdapterGraph;
  if (typeof xmlOrGraph === "string") {
    const parsed = parseUxmlXml(xmlOrGraph);
    if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };
    graph = parsed.graph;
  } else {
    graph = xmlOrGraph;
  }

  const lineMap = new Map<string, UxmlPipelineDigest>();
  const interactive: UxmlTopologyDigest["interactiveComponents"] = [];
  const a2c = new Map<string, string>();
  for (const a of graph.anchors) a2c.set(a.id, a.componentId);

  const connSet = new Set<string>();
  const connections: { from: string; to: string; kind: string }[] = [];

  for (const c of graph.components) {
    const ref = c.pipelineRef || "UNASSIGNED";
    const raw = (c.rawAttributes ?? {}) as Record<string, unknown>;
    const norm = (c.normalized ?? {}) as Record<string, unknown>;
    const typ = String(c.normalizedType || c.type || "UNKNOWN").toUpperCase();
    const sub = typeof norm.subtype === "string" && norm.subtype ? norm.subtype : (typeof raw.SUBTYPE === "string" ? raw.SUBTYPE : undefined);

    let line = lineMap.get(ref);
    if (!line) {
      line = {
        pipelineRef: ref,
        fluid: typeof raw.FLUID === "string" ? raw.FLUID : undefined,
        temperatureC: readNum(raw, "TEMPERATURE-1", "temperature1C"),
        pressureKPa: readNum(raw, "PRESSURE-1", "pressure1KPa"),
        pipingClass: typeof raw["PIPING-CLASS"] === "string" ? raw["PIPING-CLASS"] : undefined,
        material: typeof raw.MATERIAL === "string" ? raw.MATERIAL : undefined,
        insulationSpec: typeof raw["INSULATION-SPEC"] === "string" ? raw["INSULATION-SPEC"] : undefined,
        insulationThicknessMm: readNum(raw, "INSULATION-THICKNESS", "insulationThickness"),
        componentCount: 0,
        pipeCount: 0,
        valveIds: [],
        teeIds: [],
        oletIds: [],
        supportIds: [],
      };
      lineMap.set(ref, line);
    } else {
      if (line.temperatureC === undefined) line.temperatureC = readNum(raw, "TEMPERATURE-1", "temperature1C");
      if (line.pressureKPa === undefined) line.pressureKPa = readNum(raw, "PRESSURE-1", "pressure1KPa");
      if (line.insulationThicknessMm === undefined) line.insulationThicknessMm = readNum(raw, "INSULATION-THICKNESS", "insulationThickness");
    }

    line.componentCount += 1;
    if (typ === "PIPE" || typ === "PIPE-RUN") line.pipeCount += 1;
    if (typ.includes("VALVE") || typ === "VALV") line.valveIds.push(c.id);
    if (typ === "TEE" || typ.startsWith("TEE-")) line.teeIds.push(c.id);
    if (typ === "OLET" || typ.endsWith("OLET")) line.oletIds.push(c.id);
    if (typ === "SUPPORT") line.supportIds.push(c.id);

    if (typ.includes("VALVE") || typ === "TEE" || typ === "OLET" || typ === "REDUCER" || typ === "SUPPORT" || typ === "SHAPE" || typ === "STEEL-MEMBER" || typ.startsWith("VESSEL") || typ.startsWith("PUMP")) {
      const solidKind = (c.derived?.engineeringGeometry as { solidRecord?: { kind?: string } } | undefined)?.solidRecord?.kind;
      interactive.push({
        id: c.id,
        type: typ,
        subtype: solidKind || (c.derived?.sectionRef ? String(c.derived.sectionRef) : sub),
        pipelineRef: ref,
        size: c.sizeRaw || (typeof raw.SIZE === "string" ? raw.SIZE : undefined),
        assemblyId: typeof raw["ASSEMBLY-ID"] === "string" ? raw["ASSEMBLY-ID"] : undefined,
        restraints: typeof raw["ENGINEERING-RESTRAINTS"] === "string" ? raw["ENGINEERING-RESTRAINTS"].slice(0, 120) : undefined,
      });
    }

    // Record cross-component engineering connections
    const etl = c.derived?.engineeringTopologyLinks;
    if (Array.isArray(etl)) {
      for (const item of etl) {
        const obj = item as { anchorIds?: string[]; metadata?: { kind?: string } };
        if (Array.isArray(obj.anchorIds) && obj.anchorIds.length >= 2) {
          const ca = a2c.get(obj.anchorIds[0]), cb = a2c.get(obj.anchorIds[1]);
          if (ca && cb && ca !== cb) {
            const key = `${ca}=>${cb}`;
            if (!connSet.has(key) && connections.length < 40) {
              connSet.add(key);
              connections.push({ from: ca, to: cb, kind: String(obj.metadata?.kind ?? "topology") });
            }
          }
        }
      }
    }
    const host = (c.derived?.engineeringOutletHost as { hostComponentId?: string } | undefined)?.hostComponentId;
    if (host && connections.length < 40) {
      connections.push({ from: host, to: c.id, kind: "midspan_olet" });
    }
  }

  return {
    ok: true,
    graph,
    digest: {
      schema_version: "uxml-topology-digest-v1",
      sourceProfile: graph.profile,
      upAxis: graph.units.upAxis ?? "Y_UP",
      units: graph.units,
      totalComponents: graph.components.length,
      pipelines: Array.from(lineMap.values()),
      interactiveComponents: interactive.slice(0, 48),
      connections,
    },
  };
}

/**
 * Validates an AI-authored `UxmlSimOverlayV1` JSON and merges it non-destructively into the
 * original uploaded UXML topology graph, emitting a dedicated `UXML-STUDIO-FULL` (.uxml) document.
 */
export function mergeUxmlSimOverlay(
  baseXmlOrGraph: string | UxmlAdapterGraph,
  rawOverlay: unknown,
): { ok: true; xml: string; graph: UxmlAdapterGraph; diagnostics: ImportDiagnostic[] } | { ok: false; diagnostics: ImportDiagnostic[] } {
  const diags: ImportDiagnostic[] = [];
  if (!rawOverlay || typeof rawOverlay !== "object" || Array.isArray(rawOverlay)) {
    return { ok: false, diagnostics: [{ severity: "error", code: "OVERLAY_NOT_OBJECT", message: "Overlay must be a JSON object." }] };
  }
  const ov = rawOverlay as Partial<UxmlSimOverlayV1>;
  if (ov.schema_version !== "uxml-sim-overlay-v1") {
    return { ok: false, diagnostics: [{ severity: "error", code: "OVERLAY_SCHEMA", message: "Expected schema_version 'uxml-sim-overlay-v1'." }] };
  }
  if (!Array.isArray(ov.params) || !ov.params.length) {
    return { ok: false, diagnostics: [{ severity: "error", code: "OVERLAY_NO_PARAMS", message: "Overlay requires >= 1 param." }] };
  }

  const parsed = typeof baseXmlOrGraph === "string" ? parseUxmlXml(baseXmlOrGraph) : { ok: true as const, graph: baseXmlOrGraph };
  if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };
  const baseGraph = parsed.graph;
  let merged: UxmlAdapterGraph;
  try {
    merged = mergeOverlay(baseGraph, ov);
  } catch (error) {
    return { ok: false, diagnostics: [{ severity: "error", code: "OVERLAY_INVALID", message: String(error) }] };
  }
  for (const r of merged.rules ?? []) {
    if (r.kind === "expr") {
      const chk = validateMathExpr(r.expression ?? "");
      if (!chk.ok) diags.push({ severity: "error", code: "OVERLAY_BAD_EXPR", message: "Rule " + r.id + ": " + chk.error });
    }
  }
  if (diags.length) return { ok: false, diagnostics: diags };

  diags.push({
    severity: "info",
    code: "OVERLAY_MERGED_OK",
    message: `Merged UxmlSimOverlayV1 onto ${baseGraph.components.length} untouched CAD components (${merged.params?.length ?? 0} params, ${merged.simCompartments?.length ?? 0} compartments, ${merged.componentBindings?.length ?? 0} bindings).`,
  });

  return { ok: true, xml: toUxmlXml(merged), graph: merged, diagnostics: diags };
}
