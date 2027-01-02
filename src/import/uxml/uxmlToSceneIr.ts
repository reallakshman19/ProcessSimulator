import {
  CLIP_MASK_ALL, CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE,
  type AnnotationSpec, type LengthUnit, type MaterialSpec, type NodeBindingsSpec, type NodeSpec, type SceneIr, type Vec3,
} from "../../contracts/ir";
import { compileStoryboardToTracks } from "../../camera/storyboardPresets";
import { validateSceneIr } from "../../contracts/validate";
import { buildGeneral3dShapeNode, buildSteelMemberNode } from "./general3dMapper";
import { metadataRegistry } from "../metadataRegistry";
import { sha256Hex, slugId } from "../sha256";
import type { ImportDiagnostic, ImportOptions } from "../types";
import { unitScaleFactor } from "../unitScale";
import { addV, alignYAxisToVectorDeg, computeBendSetback, distV, midV, normV, parseDirectionVector, subV } from "./orientation";
import {
  DEFAULT_UXML_LAYERS, type UxmlAdapterGraph, type UxmlAnchor, type UxmlComponent,
  type UxmlComponentBinding, type UxmlImportLayers, type UxmlImportResult, type UxmlPoint3D, type UxmlSupport,
} from "./types";
import { synthesizeUxmlPipingSim } from "./uxmlAutoSimSynth";
import { normalizeLengthUnit, parseUxmlXml } from "./uxmlReader";

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const r3v = (v: Vec3): Vec3 => [r3(v[0]), r3(v[1]), r3(v[2])];

function readNum(obj: Record<string, unknown> | undefined, ...keys: string[]): number | null {
  if (!obj) return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

function readNumericOd(comp: UxmlComponent, boreScale: number, diags: ImportDiagnostic[]): number {
  const eg = (comp.derived?.engineeringGeometry ?? {}) as Record<string, unknown>;
  const dim = (comp.derived?.dimensions ?? {}) as Record<string, unknown>;
  const raw = (comp.rawAttributes ?? {}) as Record<string, unknown>;
  const rawOd = readNum(eg, "odMm", "flangeOdMm", "gasketOdMm", "oletOdMm")
    ?? readNum(dim, "odMm")
    ?? readNum(raw, "odMm", "OutsideDiameter");
  if (rawOd !== null && rawOd > 0) return rawOd * boreScale;
  if (typeof comp.bore === "number" && comp.bore > 0) {
    diags.push({ severity: "warn", code: "UXML_OD_FALLBACK_NOMINAL_BORE", message: `'${comp.id}' using nominal bore.` });
    return comp.bore * boreScale;
  }
  return 0.16;
}

function classifyEntity(comp: UxmlComponent): string {
  const t = String(comp.normalizedType || comp.type || "UNKNOWN").trim().toUpperCase().replace(/_/g, "-");
  if (t === "PIPE" || t === "PIPE-RUN") return "PIPE";
  if (t === "ELBOW" || t === "BEND" || t === "ELBO") return "ELBOW";
  if (t === "TEE" || t.startsWith("TEE-")) return "TEE";
  if (t === "OLET" || t.endsWith("OLET")) return "OLET";
  if (t.includes("VALVE") || t === "VALV") return "VALVE";
  if (t === "REDUCER-ECCENTRIC") return "REDUCER-ECCENTRIC";
  if (t.includes("REDUCER") || t === "REDU") {
    const sub = String((comp.normalized as Record<string, unknown>)?.subtype ?? (comp.rawAttributes as Record<string, unknown>)?.SUBTYPE ?? "").toUpperCase();
    return sub.includes("ECC") ? "REDUCER-ECCENTRIC" : "REDUCER-CONCENTRIC";
  }
  if (t === "BLIND-FLANGE") return "BLIND-FLANGE";
  if (t.includes("FLANGE") || t === "FLAN") return "FLANGE";
  if (t === "GASKET" || t === "CAP") return t;
  if (t === "SUPPORT" || t === "ATTA" || t === "ANCI") return "SUPPORT";
  if (t === "SHAPE" || t === "DERIVED-SOLID" || t === "PLACED-OBJECT") return "SHAPE";
  if (t === "STEEL-MEMBER" || t === "STEEL" || t === "CABLE-TRAY" || t === "CABLE_TRAY") return "STEEL-MEMBER";
  if (t.startsWith("VESSEL") || t.startsWith("PUMP") || t === "HEAT-EXCHANGER" || t === "SKID-BOX" || t === "EQUIPMENT-SHELL" || t === "EQUIPMENT-MACRO") return "EQUIPMENT";
  if (t === "NOZZLE") return "NOZZLE";
  if (["BAFFLE", "WEIR", "MIST-PAD", "FLUID-ZONE", "TUBE-BUNDLE"].includes(t)) return "INTERNAL";
  return "UNKNOWN";
}

function countConnectedGroups(graph: UxmlAdapterGraph): number {
  const adj = new Map<string, Set<string>>(), p2c = new Map<string, string>(), a2c = new Map<string, string>();
  for (const c of graph.components) adj.set(c.id, new Set());
  for (const p of graph.ports) p2c.set(p.id, p.componentId);
  for (const a of graph.anchors) a2c.set(a.id, a.componentId);
  const link = (a: string, b: string) => { if (a !== b && adj.has(a) && adj.has(b)) { adj.get(a)!.add(b); adj.get(b)!.add(a); } };
  for (const p of graph.ports) if (p.connectedPortId && p2c.has(p.connectedPortId)) link(p.componentId, p2c.get(p.connectedPortId)!);
  // Also follow CEG derived.engineeringTopologyLinks & engineeringOutletHost
  for (const c of graph.components) {
    const etl = c.derived?.engineeringTopologyLinks;
    if (Array.isArray(etl)) {
      for (const item of etl) {
        const aids = (item as { anchorIds?: string[] })?.anchorIds;
        if (Array.isArray(aids) && aids.length >= 2) {
          const ca = a2c.get(aids[0]), cb = a2c.get(aids[1]);
          if (ca && cb) link(ca, cb);
        }
      }
    }
    const host = (c.derived?.engineeringOutletHost as { hostComponentId?: string } | undefined)?.hostComponentId;
    if (host) link(c.id, host);
  }
  const vis = new Set<string>(); let g = 0;
  for (const id of adj.keys()) { if (vis.has(id)) continue; g++; const q = [id]; vis.add(id); while (q.length) { const c = q.pop()!; for (const n of adj.get(c) ?? []) if (!vis.has(n)) { vis.add(n); q.push(n); } } }
  return g;
}

function parseSupportRestraints(comp: UxmlComponent, sup?: UxmlSupport): string[] {
  const out: string[] = [];
  if (sup?.restraints?.length) {
    for (const r of sup.restraints) out.push(`${r.kind}${r.direction ? `(${r.direction})` : ""}${r.gapMm ? ` gap=${r.gapMm}mm` : ""}`);
  }
  const rawStr = (comp.rawAttributes as Record<string, unknown>)?.["ENGINEERING-RESTRAINTS"];
  if (!out.length && typeof rawStr === "string" && rawStr.trim().startsWith("[")) {
    try {
      const arr = JSON.parse(rawStr) as { kind?: string; direction?: string | null; frame?: string; gap?: number | null }[];
      for (const r of arr) out.push(`${r.kind ?? "REST"}${r.direction ? `(${r.direction}${r.frame ? `:${r.frame}` : ""})` : ""}${r.gap ? ` gap=${r.gap}mm` : ""}`);
    } catch { /* ignore */ }
  }
  return out;
}

function registerCompMetadata(nodeId: string, comp: UxmlComponent, cls: string, restraints?: string[]): void {
  const raw = (comp.rawAttributes ?? {}) as Record<string, unknown>;
  const eg = (comp.derived?.engineeringGeometry ?? {}) as Record<string, unknown>;
  const dim = (comp.derived?.dimensions ?? {}) as Record<string, unknown>;
  const norm = (comp.normalized ?? {}) as Record<string, unknown>;
  metadataRegistry.set(nodeId, {
    nodeId,
    sourceComponentId: comp.id,
    entityType: cls,
    subtype: typeof norm.subtype === "string" && norm.subtype ? norm.subtype : (typeof raw.SUBTYPE === "string" ? raw.SUBTYPE : undefined),
    pipelineRef: comp.pipelineRef,
    assemblyId: typeof raw["ASSEMBLY-ID"] === "string" ? raw["ASSEMBLY-ID"] : undefined,
    assemblyRole: typeof raw["ASSEMBLY-ROLE"] === "string" ? raw["ASSEMBLY-ROLE"] : undefined,
    pipingClass: typeof raw["PIPING-CLASS"] === "string" ? raw["PIPING-CLASS"] : undefined,
    material: typeof raw.MATERIAL === "string" ? raw.MATERIAL : undefined,
    schedule: typeof raw.SCHEDULE === "string" && raw.SCHEDULE ? raw.SCHEDULE : undefined,
    rating: typeof raw.RATING === "string" && raw.RATING ? raw.RATING : undefined,
    nominalSize: comp.sizeRaw || (typeof raw.SIZE === "string" ? raw.SIZE : undefined),
    odMm: readNum(eg, "odMm", "flangeOdMm", "gasketOdMm", "oletOdMm") ?? readNum(dim, "odMm") ?? undefined,
    wallThicknessMm: readNum(eg, "wallThicknessMm") ?? readNum(dim, "wallThicknessMm") ?? undefined,
    dryMassKg: readNum(raw, "DRY-MASS-KG", "WEIGHT", "dryMassKg") ?? readNum(dim, "weightKg") ?? undefined,
    fluid: typeof raw.FLUID === "string" ? raw.FLUID : undefined,
    temperatureC: readNum(raw, "TEMPERATURE-1", "temperature1C") ?? undefined,
    pressureKPa: readNum(raw, "PRESSURE-1", "pressure1KPa") ?? undefined,
    insulationSpec: typeof raw["INSULATION-SPEC"] === "string" ? raw["INSULATION-SPEC"] : undefined,
    insulationThicknessMm: readNum(raw, "INSULATION-THICKNESS", "insulationThickness") ?? undefined,
    catalogueRecordId: typeof raw["CATALOGUE-RECORD-ID"] === "string" && raw["CATALOGUE-RECORD-ID"] ? raw["CATALOGUE-RECORD-ID"] : undefined,
    catalogueSource: typeof raw["CATALOGUE-SOURCE"] === "string" && raw["CATALOGUE-SOURCE"] ? raw["CATALOGUE-SOURCE"] : undefined,
    catalogueRevision: typeof raw["CATALOGUE-REVISION"] === "string" && raw["CATALOGUE-REVISION"] ? raw["CATALOGUE-REVISION"] : undefined,
    supportRestraints: restraints?.length ? restraints : undefined,
    diagnostics: Array.isArray(comp.diagnostics) ? comp.diagnostics.map((d) => ({ severity: String(d.severity ?? "INFO"), code: String(d.code ?? ""), message: String(d.message ?? "") })) : undefined,
  });
}

export async function importUxml(
  filename: string,
  buffer: ArrayBuffer,
  opts: ImportOptions & { uxmlLayers?: Partial<UxmlImportLayers> },
): Promise<UxmlImportResult> {
  let xml: string;
  try {
    xml = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return { ok: false, diagnostics: [{ severity: "error", code: "UXML_INVALID_ENCODING", message: "Expected UTF-8 XML." }] };
  }
  const parsed = parseUxmlXml(xml);
  if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };

  const graph = parsed.graph;
  const diags: ImportDiagnostic[] = [...parsed.diagnostics];
  const layers: UxmlImportLayers = { ...DEFAULT_UXML_LAYERS, ...(opts.uxmlLayers ?? {}) };
  const sha = await sha256Hex(buffer);
  const assetId = slugId("uxml", filename, sha);
  const ns = assetId.slice(-6);

  // Fast Path 1: Pure UXML-STUDIO-FULL with authored sceneNodes (zero geometry loss round-trip!)
  // When enrichedBy === "uxml-sim-overlay-v1", always run topology/General-3D mapping + overlay merge below.
  if (parsed.profile === "UXML-STUDIO-FULL" && graph.sceneNodes?.length && graph.solver && graph.camera && graph.cutaway && graph.header?.enrichedBy !== "uxml-sim-overlay-v1") {
    // A full scene is loaded in its authored unit, without rescaling CAD records.
    const declared = normalizeLengthUnit(graph.units.length ?? graph.units.coordinates);
    const supported = declared === "m" || declared === "mm" || declared === "ft";
    const unit = supported ? declared : opts.explicitUnitOverride;
    if (unit !== "m" && unit !== "mm" && unit !== "ft") {
      return { ok: false, needsUnitOverride: true, diagnostics: [{ severity: "error", code: "UXML_UNIT_MISSING",
        message: "Studio scene requires an authored length unit (m, mm or ft)." }] };
    }
    const hdr = graph.header as Record<string, unknown>;
    const rawScene: SceneIr = {
      schema_version: "motion-scene-ir-v1",
      scene_id: typeof hdr.sceneId === "string" && hdr.sceneId ? hdr.sceneId : `uxml_${ns}`,
      title: typeof hdr.title === "string" && hdr.title ? hdr.title : filename.replace(/\.uxml$/i, ""),
      description: typeof hdr.description === "string" ? hdr.description : undefined,
      provenance: (hdr.provenance as SceneIr["provenance"]) ?? "EXTERNAL_REFERENCE",
      domain_packs: Array.isArray(hdr.domainPacks) ? (hdr.domainPacks as string[]) : ["process-piping"],
      units: { length: unit, time: "s" },
      scope_notice: typeof hdr.scopeNotice === "string" && hdr.scopeNotice ? hdr.scopeNotice : `Imported UXML-STUDIO-FULL (${filename}).`,
      solver: graph.solver,
      params: graph.params ?? [],
      rules: graph.rules ?? [],
      joints: graph.joints ?? [],
      sim_network: (graph.simCompartments?.length || graph.simLinks?.length) ? { compartments: graph.simCompartments ?? [], links: graph.simLinks ?? [] } : undefined,
      scenarios: graph.scenarios ?? [],
      lighting: graph.lighting,
      camera: graph.camera,
      cutaway: graph.cutaway,
      materials: graph.materials ?? [],
      imported_assets: graph.importedAssets ?? [],
      nodes: graph.sceneNodes,
      emitters: graph.emitters ?? [],
      colliders: graph.colliders ?? [],
      annotations: graph.annotations ?? [],
      audio_cues: graph.audioCues ?? [],
      storyboard: graph.storyboard ?? [],
      macro_assembly: graph.macroAssembly,
      timeline: { tracks: graph.timelineTracks ?? [] },
    };
    const v = validateSceneIr(rawScene);
    if (!v.ok) {
      return { ok: false, diagnostics: v.issues.map((i) => ({ severity: "error", code: "UXML_STUDIO_IR_INVALID", message: `${i.path}: ${i.message}` })) };
    }
    diags.push({ severity: "info", code: "UXML_STUDIO_FULL_OK", message: `Hydrated UXML-STUDIO-FULL (${v.scene.nodes.length} nodes, ${v.scene.params.length} params, ${v.scene.rules.length} rules).` });
    return {
      ok: true,
      asset: {
        id: assetId, format: "uxml", source_filename: filename, source_sha256: sha,
        source_unit: unit,
        unit_source: supported ? "file_header" : "user_override", scale_to_scene: 1,
        schema_tag: `${parsed.profile}/${graph.schemaVersion}`,
        tessellation_status: "TOPOLOGY_NATIVE_NODES", provenance: "EXTERNAL_REFERENCE",
        summary: { nodes: v.scene.nodes.length, params: v.scene.params.length, rules: v.scene.rules.length },
      },
      subtree: {
        rootGroupId: v.scene.nodes[0]?.id ?? `uxml_root_${ns}`,
        materials: v.scene.materials,
        nodes: v.scene.nodes,
        annotations: v.scene.annotations,
        params: v.scene.params,
        rules: v.scene.rules,
        joints: v.scene.joints,
        sim_network: v.scene.sim_network,
        scenarios: v.scene.scenarios,
        entityCounts: { SCENE_NODE: v.scene.nodes.length },
        plantCentroidSourceUnits: [0, 0, 0],
        connectedGroups: countConnectedGroups(graph),
        fullScene: v.scene,
        preservedTopology: graph,
      },
      diagnostics: diags,
    };
  }

  // Standard & High-Fidelity CEG Topology Path (`uxml-topology-v1` / `WT01_C2.uxml`)
  const headerUnit = normalizeLengthUnit(graph.units?.coordinates ?? graph.units?.length);
  let sourceUnit: LengthUnit | null = headerUnit, unitSource: "file_header" | "user_override" = "file_header";
  if (!sourceUnit) {
    if (opts.explicitUnitOverride) { sourceUnit = opts.explicitUnitOverride; unitSource = "user_override"; }
    else return { ok: false, needsUnitOverride: true, diagnostics: [{ severity: "error", code: "UXML_UNIT_MISSING", message: "UXML missing coordinate unit." }] };
  }
  const boreUnit: LengthUnit = normalizeLengthUnit(graph.units?.bore) ?? "mm";
  const coordScale = unitScaleFactor(sourceUnit, opts.targetSceneUnit);
  const boreScale = unitScaleFactor(boreUnit, opts.targetSceneUnit);
  const isZUp = graph.units?.upAxis === "Z_UP";

  // Compute source centroid across all valid anchors (and inline point fallbacks)
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity, fc = 0;
  const accumPt = (p?: UxmlPoint3D | null) => {
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
      fc++;
    }
  };
  for (const a of graph.anchors) accumPt(a.point);
  if (fc === 0) {
    for (const c of graph.components) {
      const raw = (c.rawAttributes ?? {}) as Record<string, unknown>;
      accumPt(raw.ep1 as UxmlPoint3D | undefined); accumPt(raw.ep2 as UxmlPoint3D | undefined); accumPt(raw.point as UxmlPoint3D | undefined);
    }
  }
  const rawCentroid: Vec3 = fc > 0 ? [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5] : [0, 0, 0];
  const nearOrigin = fc > 0 && Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY), Math.abs(minZ), Math.abs(maxZ)) * coordScale <= 20;
  const keepAuthoredOrigin = Boolean(
    graph.header?.preserveOrigin === true ||
    parsed.profile === "UXML-STUDIO-FULL" ||
    (nearOrigin && (graph.components.some((c) => ["SHAPE", "STEEL-MEMBER"].includes(classifyEntity(c))) || graph.emitters?.length || graph.storyboard?.length))
  );
  const centroidSrc: Vec3 = keepAuthoredOrigin ? [0, 0, 0] : rawCentroid;
  // Convert plant coordinates into Three.js Y-up space: Z-Up (x, y, z) -> (x, z, -y)
  const toScene = (p: UxmlPoint3D): Vec3 => {
    const dx = (p.x - centroidSrc[0]) * coordScale;
    const dy = (p.y - centroidSrc[1]) * coordScale;
    const dz = (p.z - centroidSrc[2]) * coordScale;
    return isZUp ? [r3(dx), r3(dz), r3(-dy)] : [r3(dx), r3(dy), r3(dz)];
  };

  const anchorsByComp = new Map<string, UxmlAnchor[]>(), supportByComp = new Map<string, UxmlSupport>();
  for (const a of graph.anchors) { const arr = anchorsByComp.get(a.componentId) ?? []; arr.push(a); anchorsByComp.set(a.componentId, arr); }
  for (const s of graph.supports) supportByComp.set(s.componentId, s);

  // Precompute preview-bend setback trims for adjacent PIPE segments sharing a VISUAL_CORNER_ONLY elbow
  const pipeTrimStart = new Map<string, number>(), pipeTrimEnd = new Map<string, number>();
  for (const c of graph.components) {
    if (classifyEntity(c) !== "ELBOW") continue;
    const raw = (c.rawAttributes ?? {}) as Record<string, unknown>;
    const bendR = readNum(raw, "BEND-RADIUS-MM", "bendRadiusMm");
    const prevSeg = typeof raw.PREV_SEGMENT_ID === "string" ? raw.PREV_SEGMENT_ID : null;
    const nextSeg = typeof raw.NEXT_SEGMENT_ID === "string" ? raw.NEXT_SEGMENT_ID : null;
    if (bendR && bendR > 0 && prevSeg && nextSeg) {
      const prevComp = graph.components.find((x) => x.id.includes(prevSeg));
      const nextComp = graph.components.find((x) => x.id.includes(nextSeg));
      if (prevComp && nextComp) {
        const pa = anchorsByComp.get(prevComp.id) ?? [], na = anchorsByComp.get(nextComp.id) ?? [];
        const p1 = pa.find((a) => a.role.toUpperCase() === "EP1")?.point, p2 = pa.find((a) => a.role.toUpperCase() === "EP2")?.point;
        const n1 = na.find((a) => a.role.toUpperCase() === "EP1")?.point, n2 = na.find((a) => a.role.toUpperCase() === "EP2")?.point;
        if (p1 && p2 && n1 && n2) {
          const dIn = normV(subV(toScene(p2), toScene(p1))), dOut = normV(subV(toScene(n2), toScene(n1)));
          const { setback } = computeBendSetback(dIn, dOut, bendR * coordScale);
          if (setback > 0.01) {
            pipeTrimEnd.set(prevComp.id, Math.min(setback, distV(toScene(p1), toScene(p2)) * 0.4));
            pipeTrimStart.set(nextComp.id, Math.min(setback, distV(toScene(n1), toScene(n2)) * 0.4));
          }
        }
      }
    }
  }

  const rootGroupId = `uxml_root_${ns}`;
  const materials: MaterialSpec[] = [
    { id: `uxml_pipe_${ns}`, preset: "steel", color: "#1e3a5f", metalness: 0.48, roughness: 0.32, opacity: 0.96, flow_stripe: true, flow_speed: 1.4, flow_color: "#38bdf8" },
    { id: `uxml_insul_${ns}`, preset: "anodized", color: "#cbd5e1", metalness: 0.4, roughness: 0.48, opacity: 0.32 },
    { id: `uxml_fitting_${ns}`, preset: "steel", color: "#475569", metalness: 0.72, roughness: 0.3, opacity: 1.0, edge_outline: true },
    { id: `uxml_gasket_${ns}`, preset: "matte", color: "#0f766e", metalness: 0.2, roughness: 0.65, opacity: 1.0 },
    { id: `uxml_valve_${ns}`, preset: "anodized", color: "#f59e0b", metalness: 0.65, roughness: 0.28, opacity: 1.0, edge_outline: true },
    { id: `uxml_support_${ns}`, preset: "anodized", color: "#10b981", metalness: 0.55, roughness: 0.38, opacity: 1.0, edge_outline: true },
    { id: `uxml_anchor_${ns}`, preset: "anodized", color: "#dc2626", metalness: 0.62, roughness: 0.34, opacity: 1.0, edge_outline: true },
    { id: `uxml_shell_${ns}`, preset: "steel", color: "#94a3b8", metalness: 0.56, roughness: 0.38, opacity: 0.46 },
    { id: `uxml_fluid_${ns}`, preset: "fluid", color: "#0ea5e9", metalness: 0.08, roughness: 0.18, opacity: 0.8 },
    { id: `uxml_unknown_${ns}`, preset: "glass", color: "#f97316", metalness: 0.1, roughness: 0.4, opacity: 0.45 },
  ];

  const nodes: NodeSpec[] = [{ id: rootGroupId, parent_id: null, name: `UXML: ${filename}`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true }];
  const annotations: AnnotationSpec[] = [], entityCounts: Record<string, number> = {};
  const countEnt = (k: string) => { entityCounts[k] = (entityCounts[k] ?? 0) + 1; };
  const pipeGroupIds = new Map<string, string>(), assemblyGroupIds = new Map<string, string>(), seenIds = new Set<string>([rootGroupId]);
  const nodeMetaTrack: { nodeId: string; compId: string; pipelineRef: string; assemblyId?: string; isWheel?: boolean }[] = [];

  const safeId = (raw: string) => {
    const b = `ux_${raw.replace(/[^a-zA-Z0-9_]/g, "_").slice(-36)}_${ns}`;
    let c = b, k = 2;
    while (seenIds.has(c)) c = `${b}_${k++}`;
    seenIds.add(c);
    return c;
  };

  const ensureLineGrp = (ref: string) => {
    const k = ref || "UNASSIGNED";
    if (pipeGroupIds.has(k)) return pipeGroupIds.get(k)!;
    const g = safeId(`grp_${k.slice(0, 18)}`);
    nodes.push({ id: g, parent_id: rootGroupId, name: k, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, tags: [`line:${k}`] });
    pipeGroupIds.set(k, g);
    return g;
  };

  const ensureAssemblyGrp = (comp: UxmlComponent, lineGid: string): string => {
    const raw = (comp.rawAttributes ?? {}) as Record<string, unknown>;
    const asmId = typeof raw["ASSEMBLY-ID"] === "string" && raw["ASSEMBLY-ID"] ? raw["ASSEMBLY-ID"] : null;
    if (!asmId) return lineGid;
    if (assemblyGroupIds.has(asmId)) return assemblyGroupIds.get(asmId)!;
    const asmKind = typeof raw["ASSEMBLY-KIND"] === "string" ? raw["ASSEMBLY-KIND"] : "ASSEMBLY";
    const gid = safeId(`asm_${asmId.slice(0, 12)}`);
    nodes.push({ id: gid, parent_id: lineGid, name: `${asmKind} (${asmId.slice(0, 8)})`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, tags: [`assembly:${asmId}`] });
    assemblyGroupIds.set(asmId, gid);
    return gid;
  };

  const findA = (comp: UxmlComponent, list: UxmlAnchor[], ...rs: string[]): Vec3 | null => {
    for (const r of rs) {
      const h = list.find((a) => a.role.toUpperCase() === r && a.point);
      if (h?.point) return toScene(h.point);
    }
    const raw = (comp.rawAttributes ?? {}) as Record<string, unknown>;
    for (const r of rs) {
      const key = r === "EP1" ? "ep1" : r === "EP2" ? "ep2" : r === "CP" ? "cp" : r === "BP" ? "bp" : "point";
      const pt = raw[key] as UxmlPoint3D | undefined;
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z)) return toScene(pt);
    }
    return null;
  };

  for (const comp of graph.components) {
    const cls = classifyEntity(comp);
    const ancs = anchorsByComp.get(comp.id) ?? [];
    const lineRef = comp.pipelineRef || "UNASSIGNED";
    const lineGid = ensureLineGrp(lineRef);
    const parentGid = ensureAssemblyGrp(comp, lineGid);
    const raw = (comp.rawAttributes ?? {}) as Record<string, unknown>;
    const eg = (comp.derived?.engineeringGeometry ?? {}) as Record<string, unknown>;
    const asmId = typeof raw["ASSEMBLY-ID"] === "string" ? raw["ASSEMBLY-ID"] : undefined;

    if ((cls === "PIPE" || cls === "ELBOW") && !layers.pipesAndElbows) continue;
    if (["TEE", "OLET", "REDUCER-CONCENTRIC", "REDUCER-ECCENTRIC", "FLANGE", "BLIND-FLANGE", "GASKET", "CAP"].includes(cls) && !layers.fittings) continue;
    if (cls === "VALVE" && !layers.valves) continue;
    if (cls === "SUPPORT" && !layers.supports) continue;
    if (["EQUIPMENT", "NOZZLE", "INTERNAL"].includes(cls) && !layers.equipment) continue;
    if ((cls === "SHAPE" || cls === "STEEL-MEMBER") && !layers.equipment) continue;
    if (cls === "UNKNOWN" && !layers.unknownProxies) continue;

    if (cls === "PIPE") {
      const rawP1 = findA(comp, ancs, "EP1"), rawP2 = findA(comp, ancs, "EP2");
      if (!rawP1 || !rawP2) continue;
      const segDir = normV(subV(rawP2, rawP1));
      const p1 = pipeTrimStart.has(comp.id) ? addV(rawP1, segDir, pipeTrimStart.get(comp.id)!) : rawP1;
      const p2 = pipeTrimEnd.has(comp.id) ? addV(rawP2, segDir, -pipeTrimEnd.get(comp.id)!) : rawP2;
      const rad = Math.max(0.025, readNumericOd(comp, boreScale, diags) * 0.5);
      const nid = safeId(comp.id);
      nodes.push({
        id: nid, parent_id: parentGid, name: `${lineRef} Pipe DN${comp.bore ?? ""}`.trim(),
        kind: "tube", material_id: `uxml_pipe_${ns}`, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1],
        visible: true, clip_mask: CLIP_MASK_MEP, tags: [`line:${lineRef}`, "uxml:pipe"],
        geom: { radius: r3(rad), corner_mode: "fillet_elbow", bend_radius: 0, tubular_segments: 20, closed: false, points: [r3v(p1), r3v(p2)] },
      });
      registerCompMetadata(nid, comp, cls);
      nodeMetaTrack.push({ nodeId: nid, compId: comp.id, pipelineRef: lineRef, assemblyId: asmId });

      // Optional clippable Mineral-Wool / Insulation Cladding Jacket
      const insulMm = readNum(raw, "INSULATION-THICKNESS", "insulationThickness");
      if (layers.insulationCladding !== false && insulMm && insulMm > 1) {
        const jId = safeId(`${comp.id}_insul`);
        nodes.push({
          id: jId, parent_id: parentGid, name: `${lineRef} Insulation (${insulMm}mm)`,
          kind: "tube", material_id: `uxml_insul_${ns}`, position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1],
          visible: true, clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, explode_vector: [0, 0.35, 0.35],
          tags: [`line:${lineRef}`, "layer:insulation"],
          geom: { radius: r3(rad + insulMm * boreScale), corner_mode: "fillet_elbow", bend_radius: 0, tubular_segments: 20, closed: false, points: [r3v(p1), r3v(p2)] },
        });
        registerCompMetadata(jId, comp, "INSULATION");
      }
      countEnt("PIPE");
    } else if (cls === "ELBOW") {
      const p1 = findA(comp, ancs, "EP1"), p2 = findA(comp, ancs, "EP2"), cp = findA(comp, ancs, "CP");
      if (!p1 || !p2) continue;
      const rad = Math.max(0.025, readNumericOd(comp, boreScale, diags) * 0.5);
      const bendR = readNum(raw, "BEND-RADIUS-MM", "bendRadiusMm");
      const bendScene = bendR ? r3(bendR * coordScale) : r3(rad * 2.5);
      const nid = safeId(comp.id);
      nodes.push({
        id: nid, parent_id: parentGid, name: `${lineRef} Elbow`, kind: "tube", material_id: `uxml_pipe_${ns}`,
        position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP,
        tags: [`line:${lineRef}`, "uxml:elbow"],
        geom: { radius: r3(rad), corner_mode: "fillet_elbow", bend_radius: bendScene, tubular_segments: 28, closed: false, points: cp ? [p1, cp, p2] : [p1, p2] },
      });
      registerCompMetadata(nid, comp, cls);
      nodeMetaTrack.push({ nodeId: nid, compId: comp.id, pipelineRef: lineRef, assemblyId: asmId });
      countEnt("ELBOW");
    } else if (cls === "FLANGE" || cls === "BLIND-FLANGE") {
      const p1 = findA(comp, ancs, "EP1", "POS"), p2 = findA(comp, ancs, "EP2");
      if (!p1) continue;
      const flangeOd = (readNum(eg, "flangeOdMm") ?? readNum(raw, "flangeOdMm") ?? ((comp.bore ?? 200) * 1.65)) * boreScale;
      const flangeThk = (readNum(eg, "flangeThicknessMm") ?? readNum(raw, "flangeThicknessMm") ?? 28) * boreScale;
      const hubBaseOd = (readNum(eg, "flangeHubBaseOdMm") ?? readNum(raw, "flangeHubBaseOdMm") ?? flangeOd * 0.72) * boreScale;
      const hubEndOd = (readNum(eg, "flangeHubEndOdMm") ?? readNum(raw, "flangeHubEndOdMm") ?? flangeOd * 0.63) * boreScale;
      const totalLen = p2 ? Math.max(flangeThk * 1.2, distV(p1, p2)) : Math.max(flangeThk * 2.5, 0.1);
      const halfL = totalLen * 0.5;
      const mating = String(eg.flangeMatingFace ?? raw.flangeMatingFace ?? "EP2").toUpperCase();
      // Revolve profile along +Y from -halfL (EP1) to +halfL (EP2)
      const profile: [number, number][] = mating === "EP1"
        ? [[hubEndOd * 0.5, halfL], [hubBaseOd * 0.5, -halfL + flangeThk], [flangeOd * 0.5, -halfL + flangeThk], [flangeOd * 0.5, -halfL]]
        : [[hubEndOd * 0.5, -halfL], [hubBaseOd * 0.5, halfL - flangeThk], [flangeOd * 0.5, halfL - flangeThk], [flangeOd * 0.5, halfL]];
      const mid = p2 ? midV(p1, p2) : p1;
      const ax = p2 ? subV(p2, p1) : ([1, 0, 0] as Vec3);
      const nid = safeId(comp.id);
      nodes.push({
        id: nid, parent_id: parentGid, name: `${String(raw["ASSEMBLY-ROLE"] ?? cls)} (${comp.sizeRaw ?? ""})`.trim(),
        kind: "revolve_profile", material_id: `uxml_fitting_${ns}`,
        position: r3v(mid), rotation_deg: alignYAxisToVectorDeg(ax), scale: [1, 1, 1],
        visible: true, clippable: true, clip_mask: CLIP_MASK_MEP,
        explode_vector: asmId ? r3v([normV(ax)[0] * (mating === "EP2" ? -0.35 : 0.35), 0, 0]) : undefined,
        tags: [`line:${lineRef}`, "uxml:flange"],
        geom: { segments: 32, profile: profile.map(([r, y]) => [r3(Math.max(0.015, r)), r3(y)]) },
      });
      registerCompMetadata(nid, comp, cls);
      nodeMetaTrack.push({ nodeId: nid, compId: comp.id, pipelineRef: lineRef, assemblyId: asmId });
      countEnt(cls);
    } else if (cls === "GASKET") {
      const p1 = findA(comp, ancs, "EP1", "POS"), p2 = findA(comp, ancs, "EP2");
      if (!p1) continue;
      const gOd = (readNum(eg, "gasketOdMm") ?? readNum(raw, "gasketOdMm") ?? ((comp.bore ?? 200) * 1.35)) * boreScale;
      const gThk = Math.max(0.012, (readNum(eg, "gasketThicknessMm") ?? (p2 ? distV(p1, p2) / boreScale : 4)) * boreScale);
      const mid = p2 ? midV(p1, p2) : p1;
      const ax = p2 ? subV(p2, p1) : ([1, 0, 0] as Vec3);
      const nid = safeId(comp.id);
      nodes.push({
        id: nid, parent_id: parentGid, name: `${String(raw["ASSEMBLY-ROLE"] ?? "GASKET")}`,
        kind: "cylinder", material_id: `uxml_gasket_${ns}`, position: r3v(mid), rotation_deg: alignYAxisToVectorDeg(ax),
        scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP, tags: [`line:${lineRef}`, "uxml:gasket"],
        geom: { radius: r3(gOd * 0.5), height: r3(gThk) },
      });
      registerCompMetadata(nid, comp, cls);
      countEnt("GASKET");
    } else if (cls === "VALVE") {
      const p1 = findA(comp, ancs, "EP1", "POS"), p2 = findA(comp, ancs, "EP2");
      if (!p1) continue;
      const rp = Math.max(0.04, readNumericOd(comp, boreScale, diags) * 0.5);
      const mid = p2 ? midV(p1, p2) : p1;
      const f2f = (readNum(eg, "faceToFaceMm") ?? readNum(raw, "faceToFaceMm")) ? (readNum(eg, "faceToFaceMm") ?? readNum(raw, "faceToFaceMm")!) * boreScale : (p2 ? Math.max(0.18, distV(p1, p2)) : rp * 3.5);
      const hwH = (readNum(eg, "valveOverallHeightMm") ?? readNum(raw, "valveOverallHeightMm") ?? 650) * boreScale;
      const hwDia = (readNum(eg, "valveHandwheelDiaMm") ?? readNum(raw, "valveHandwheelDiaMm") ?? 320) * boreScale;
      const rAx = p2 ? normV(subV(p2, p1)) : ([1, 0, 0] as Vec3);
      const aAx = parseDirectionVector((comp.derived?.actuatorAxis as "+Y") ?? "+Y");
      const vg = safeId(comp.id);
      const bodyId = safeId(`${comp.id}_body`), stemId = safeId(`${comp.id}_stem`), wheelId = safeId(`${comp.id}_wheel`);
      nodes.push(
        { id: vg, parent_id: parentGid, name: `${String(raw.SUBTYPE ?? "GATE")} VALVE DN${comp.bore ?? ""}`.trim(), kind: "group", position: r3v(mid), rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, explode_vector: [0, 0.45, 0], tags: [`line:${lineRef}`, "uxml:valve"] },
        { id: bodyId, parent_id: vg, name: `${comp.id} Body`, kind: "capsule", material_id: `uxml_valve_${ns}`, position: [0, 0, 0], rotation_deg: alignYAxisToVectorDeg(rAx), scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_MEP, geom: { radius: r3(rp * 1.38), length: r3(Math.max(0.08, f2f * 0.52)) } },
        { id: stemId, parent_id: vg, name: `${comp.id} Bonnet & Stem`, kind: "cylinder", material_id: `uxml_fitting_${ns}`, position: r3v([aAx[0] * hwH * 0.42, aAx[1] * hwH * 0.42, aAx[2] * hwH * 0.42]), rotation_deg: alignYAxisToVectorDeg(aAx), scale: [1, 1, 1], visible: true, geom: { radius: r3(rp * 0.36), height: r3(hwH * 0.72) } },
        { id: wheelId, parent_id: vg, name: `${comp.id} Handwheel`, kind: "torus", material_id: `uxml_valve_${ns}`, position: r3v([aAx[0] * hwH * 0.82, aAx[1] * hwH * 0.82, aAx[2] * hwH * 0.82]), rotation_deg: [90, 0, 0], scale: [1, 1, 1], visible: true, geom: { radius: r3(hwDia * 0.5), tube: r3(Math.max(0.018, hwDia * 0.08)) } },
      );
      registerCompMetadata(vg, comp, cls);
      registerCompMetadata(bodyId, comp, cls);
      registerCompMetadata(wheelId, comp, cls);
      nodeMetaTrack.push({ nodeId: wheelId, compId: comp.id, pipelineRef: lineRef, assemblyId: asmId, isWheel: true });
      countEnt("VALVE");
    } else if (cls === "TEE") {
      const p1 = findA(comp, ancs, "EP1"), p2 = findA(comp, ancs, "EP2"), cp = findA(comp, ancs, "CP"), bp = findA(comp, ancs, "BP");
      if (!p1 || !p2) continue;
      const runR = Math.max(0.028, readNumericOd(comp, boreScale, diags) * 0.5);
      const brOd = (readNum(eg, "branchOdMm") ?? readNum(raw, "branchOdMm") ?? comp.branchBore ?? (comp.bore ?? 150) * 0.8) * boreScale;
      const tg = safeId(comp.id), runId = safeId(`${comp.id}_run`);
      nodes.push(
        { id: tg, parent_id: parentGid, name: comp.name || comp.id, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, tags: [`line:${lineRef}`, "uxml:tee"] },
        { id: runId, parent_id: tg, name: `${comp.name || comp.id} Run`, kind: "cylinder", material_id: `uxml_fitting_${ns}`, position: r3v(midV(p1, p2)), rotation_deg: alignYAxisToVectorDeg(subV(p2, p1)), scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP, geom: { radius: r3(runR * 1.12), height: r3(Math.max(0.06, distV(p1, p2))) } },
      );
      registerCompMetadata(runId, comp, cls);
      if (cp && bp && distV(cp, bp) > 0.01) {
        const brId = safeId(`${comp.id}_branch`);
        nodes.push({ id: brId, parent_id: tg, name: `${comp.name || comp.id} Branch`, kind: "cylinder", material_id: `uxml_fitting_${ns}`, position: r3v(midV(cp, bp)), rotation_deg: alignYAxisToVectorDeg(subV(bp, cp)), scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP, geom: { radius: r3(Math.max(0.022, brOd * 0.56)), height: r3(distV(cp, bp)) } });
        registerCompMetadata(brId, comp, cls);
      }
      countEnt("TEE");
    } else if (cls === "OLET") {
      const host = comp.derived?.engineeringOutletHost as { centerlinePointMm?: UxmlPoint3D } | undefined;
      const pStart = host?.centerlinePointMm ? toScene(host.centerlinePointMm) : findA(comp, ancs, "EP1", "POS");
      const pEnd = findA(comp, ancs, "EP2");
      if (!pStart) continue;
      const oletR = Math.max(0.02, ((readNum(eg, "oletOdMm", "odMm") ?? 88.9) * boreScale) * 0.5);
      const mid = pEnd ? midV(pStart, pEnd) : pStart;
      const len = pEnd ? Math.max(0.04, distV(pStart, pEnd)) : 0.08;
      const ax = pEnd && distV(pStart, pEnd) > 1e-4 ? subV(pEnd, pStart) : ([0, 1, 0] as Vec3);
      const nid = safeId(comp.id);
      nodes.push({
        id: nid, parent_id: parentGid, name: `${String(raw.SUBTYPE ?? "WELDOLET")} DN${comp.bore ?? ""}`.trim(),
        kind: "cylinder", material_id: `uxml_fitting_${ns}`, position: r3v(mid), rotation_deg: alignYAxisToVectorDeg(ax),
        scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_MEP, tags: [`line:${lineRef}`, "uxml:olet"],
        geom: { radius_bottom: r3(oletR * 1.25), radius_top: r3(oletR * 0.85), height: r3(len) },
      });
      registerCompMetadata(nid, comp, cls);
      countEnt("OLET");
    } else if (cls === "SUPPORT") {
      const p = findA(comp, ancs, "SUPPORT_POINT", "POS", "EP1");
      if (!p) continue;
      const sup = supportByComp.get(comp.id);
      const norm = (comp.normalized ?? {}) as Record<string, unknown>;
      const sType = String(sup?.type || norm.supportKind || raw["SUPPORT-KIND"] || raw.SUBTYPE || "REST").toUpperCase();
      const restraints = parseSupportRestraints(comp, sup);
      const rp = Math.max(0.045, readNumericOd(comp, boreScale, diags) * 0.5);
      const nid = safeId(comp.id);
      const isSpring = sType.includes("SPRING"), isAnchor = sType.includes("ANCHOR"), isGuide = sType.includes("GUIDE"), isStop = sType.includes("LINESTOP");
      nodes.push({
        id: nid, parent_id: parentGid, name: `${comp.name || comp.id} (${restraints.join(" + ") || sType})`,
        kind: isSpring ? "coil" : isGuide || isStop ? "torus" : "box",
        material_id: isAnchor ? `uxml_anchor_${ns}` : `uxml_support_${ns}`,
        position: r3v([p[0], p[1] + (isSpring ? rp * 1.8 : isGuide || isStop ? 0 : -rp * 1.25), p[2]]),
        rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clip_mask: CLIP_MASK_STRUCTURE,
        tags: [`line:${lineRef}`, `support:${sType.toLowerCase()}`],
        geom: isSpring
          ? { radius: r3(rp * 0.65), height: r3(rp * 2.4), turns: 5 }
          : isGuide || isStop
            ? { radius: r3(rp * 1.45), tube: r3(Math.max(0.025, rp * 0.25)) }
            : { width: r3(rp * (isAnchor ? 2.4 : 1.9)), height: r3(rp * (isAnchor ? 1.8 : 1.1)), depth: r3(rp * (isAnchor ? 2.4 : 2.0)) },
      });
      registerCompMetadata(nid, comp, cls, restraints);
      if (layers.generateAnnotations) {
        annotations.push({ id: `ann_${nid}`, kind: "label", text: `${comp.name || comp.id} ${sType}`, anchor: r3v(p), offset_px: [0, 22] });
      }
      countEnt("SUPPORT");
    } else if (cls === "EQUIPMENT") {
      const p1 = findA(comp, ancs, "EP1"), p2 = findA(comp, ancs, "EP2"), pos = findA(comp, ancs, "POS") ?? (p1 && p2 ? midV(p1, p2) : null);
      if (!pos) continue;
      const sR = Math.max(0.2, ((readNum(eg, "odMm") ?? comp.bore ?? 1200) * boreScale) * 0.5);
      const sL = p1 && p2 ? Math.max(0.2, distV(p1, p2)) : 2.4;
      const nid = safeId(comp.id);
      nodes.push({ id: nid, parent_id: parentGid, name: comp.name || comp.id, kind: "capsule", material_id: `uxml_shell_${ns}`, position: r3v(pos), rotation_deg: p1 && p2 ? alignYAxisToVectorDeg(subV(p2, p1)) : [0, 0, 90], scale: [1, 1, 1], visible: true, clippable: true, geom: { radius: r3(sR), length: r3(sL) } });
      registerCompMetadata(nid, comp, cls);
      countEnt("EQUIPMENT");
    } else if (cls === "REDUCER-CONCENTRIC" || cls === "REDUCER-ECCENTRIC") {
      const p1 = findA(comp, ancs, "EP1"), p2 = findA(comp, ancs, "EP2");
      if (!p1 || !p2) continue;
      const r1 = Math.max(0.025, readNumericOd(comp, boreScale, diags) * 0.5);
      const smallOd = readNum(eg, "reducerSmallOdMm") ?? readNum(raw, "reducerSmallOdMm");
      const r2 = smallOd ? smallOd * boreScale * 0.5 : r1 * 0.72;
      const nid = safeId(comp.id);
      nodes.push({
        id: nid, parent_id: parentGid, name: comp.name || comp.id, kind: "cylinder", material_id: `uxml_fitting_${ns}`,
        position: r3v(midV(p1, p2)), rotation_deg: alignYAxisToVectorDeg(subV(p2, p1)), scale: [1, 1, 1],
        visible: true, clip_mask: CLIP_MASK_MEP, tags: [`line:${lineRef}`, "uxml:reducer"],
        geom: { radius_bottom: r3(r1), radius_top: r3(r2), height: r3(Math.max(0.06, distV(p1, p2))), eccentric_offset: cls === "REDUCER-ECCENTRIC" ? [r3(r1 - r2), 0] : undefined },
      });
      registerCompMetadata(nid, comp, cls);
      countEnt(cls);
    } else if (cls === "SHAPE") {
      const nid = safeId(comp.id);
      const node = buildGeneral3dShapeNode(comp, ancs, nid, parentGid, lineRef, { ns, isZUp, coordScale, toScene, findA, materials });
      if (node) {
        nodes.push(node);
        registerCompMetadata(nid, comp, cls);
        nodeMetaTrack.push({ nodeId: nid, compId: comp.id, pipelineRef: lineRef, assemblyId: asmId });
        countEnt("SHAPE");
      } else {
        const p = findA(comp, ancs, "ORIGIN", "POS", "EP1") ?? [0, 0, 0];
        nodes.push({ id: nid, parent_id: parentGid, name: `[PROXY:SHAPE] ${comp.name || comp.id}`, kind: "box", material_id: `uxml_unknown_${ns}`, position: r3v(p), rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { width: 0.35, height: 0.35, depth: 0.35 } });
        registerCompMetadata(nid, comp, "SHAPE");
        diags.push({ severity: "warn", code: "UXML_UNKNOWN_ENTITY_PROXY", message: `Unmapped '${comp.id}' rendered as amber proxy.` });
        countEnt("UNKNOWN_PROXY");
      }
    } else if (cls === "STEEL-MEMBER") {
      const nid = safeId(comp.id);
      const node = buildSteelMemberNode(comp, ancs, nid, parentGid, lineRef, { ns, isZUp, coordScale, toScene, findA, materials });
      if (node) {
        nodes.push(node);
        registerCompMetadata(nid, comp, cls);
        nodeMetaTrack.push({ nodeId: nid, compId: comp.id, pipelineRef: lineRef, assemblyId: asmId });
        countEnt("STEEL-MEMBER");
      } else {
        const p = findA(comp, ancs, "EP1", "POS") ?? [0, 0, 0];
        nodes.push({ id: nid, parent_id: parentGid, name: `[PROXY:STEEL-MEMBER] ${comp.name || comp.id}`, kind: "box", material_id: `uxml_unknown_${ns}`, position: r3v(p), rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { width: 0.35, height: 0.35, depth: 0.35 } });
        registerCompMetadata(nid, comp, "STEEL-MEMBER");
        diags.push({ severity: "warn", code: "UXML_UNKNOWN_ENTITY_PROXY", message: `Unmapped '${comp.id}' rendered as amber proxy.` });
        countEnt("UNKNOWN_PROXY");
      }
    } else if (cls !== "UNKNOWN") {
      const p1 = findA(comp, ancs, "EP1", "POS", "CP"), p2 = findA(comp, ancs, "EP2");
      if (!p1) continue;
      const rp = Math.max(0.03, readNumericOd(comp, boreScale, diags) * 0.5);
      const nid = safeId(comp.id);
      nodes.push({ id: nid, parent_id: parentGid, name: comp.name || comp.id, kind: "cylinder", material_id: `uxml_fitting_${ns}`, position: r3v(p2 ? midV(p1, p2) : p1), rotation_deg: p2 ? alignYAxisToVectorDeg(subV(p2, p1)) : [0, 0, 90], scale: [1, 1, 1], visible: true, geom: { radius: r3(rp * 1.3), height: r3(p2 ? Math.max(0.05, distV(p1, p2)) : 0.12) } });
      registerCompMetadata(nid, comp, cls);
      countEnt(cls);
    } else {
      const p = findA(comp, ancs, "POS", "EP1", "CP") ?? [0, 0, 0];
      const nid = safeId(comp.id);
      nodes.push({ id: nid, parent_id: parentGid, name: `[PROXY:${comp.type}] ${comp.name || comp.id}`, kind: "box", material_id: `uxml_unknown_${ns}`, position: r3v(p), rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, geom: { width: 0.35, height: 0.35, depth: 0.35 } });
      registerCompMetadata(nid, comp, "UNKNOWN");
      diags.push({ severity: "warn", code: "UXML_UNKNOWN_ENTITY_PROXY", message: `Unmapped '${comp.id}' rendered as amber proxy.` });
      countEnt("UNKNOWN_PROXY");
    }
  }

  // Merge authored Studio V2 materials & extra_nodes (from UxmlSimOverlayV1 or hybrid UXML)
  if (graph.materials?.length) {
    for (const m of graph.materials) {
      const ix = materials.findIndex((x) => x.id === m.id);
      if (ix >= 0) materials[ix] = m;
      else materials.push(m);
    }
  }
  if (graph.sceneNodes?.length) {
    for (const sn of graph.sceneNodes) {
      const ix = nodes.findIndex((x) => x.id === sn.id);
      const nextSn: NodeSpec = { ...sn, parent_id: sn.parent_id ?? rootGroupId };
      if (ix >= 0) nodes[ix] = nextSn;
      else nodes.push(nextSn);
      seenIds.add(sn.id);
      nodeMetaTrack.push({ nodeId: sn.id, compId: sn.id, pipelineRef: "UNASSIGNED" });
    }
  }

  // Apply explicit <ComponentBindings> or Auto-Synthesized Thermal/Flow Sim Bindings
  const autoSim = layers.autoSynthesizeSim !== false && !graph.simCompartments?.length ? synthesizeUxmlPipingSim(graph) : null;
  const activeBindings: UxmlComponentBinding[] = [
    ...(autoSim?.componentBindings ?? []),
    ...(graph.componentBindings ?? []),
  ];
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const removedNodeIds = new Set<string>();
  for (const cb of activeBindings) {
    for (const tr of nodeMetaTrack) {
      const matches =
        (cb.targetKind === "nodeId" && tr.nodeId === cb.targetId) ||
        (cb.targetKind === "componentId" && tr.compId === cb.targetId) ||
        (cb.targetKind === "pipelineRef" && tr.pipelineRef === cb.targetId && !tr.isWheel) ||
        (cb.targetKind === "assemblyId" && tr.assemblyId === cb.targetId);
      if (!matches) continue;
      const nd = nodeById.get(tr.nodeId);
      if (!nd) continue;
      if (cb.remove) { removedNodeIds.add(nd.id); continue; }
      if (cb.hide) nd.visible = false;
      if (cb.clippable !== undefined) nd.clippable = cb.clippable;
      if (cb.material_id) nd.material_id = cb.material_id;
      if (Object.keys(cb.bindings ?? {}).length) nd.bindings = { ...(nd.bindings ?? {}), ...(cb.bindings as NodeBindingsSpec) };
      if (cb.explode_vector) nd.explode_vector = cb.explode_vector;
      if (cb.clip_mask !== undefined) nd.clip_mask = cb.clip_mask;
    }
  }
  if (removedNodeIds.size) {
    for (let i = nodes.length - 1; i >= 0; i--) if (removedNodeIds.has(nodes[i].id)) nodes.splice(i, 1);
  }

  if (graph.annotations?.length) {
    for (const ann of graph.annotations) {
      const ix = annotations.findIndex((a) => a.id === ann.id);
      if (ix >= 0) annotations[ix] = ann;
      else annotations.push(ann);
    }
  }

  const connectedGroups = countConnectedGroups(graph);
  const hasRichStudioLayers = Boolean(
    graph.sceneNodes?.length || graph.emitters?.length || graph.colliders?.length ||
    graph.audioCues?.length || graph.storyboard?.length || graph.timelineTracks?.length
  );
  let fullScene: SceneIr | undefined;
  if (parsed.profile === "UXML-STUDIO-FULL" && hasRichStudioLayers && graph.solver && graph.camera && graph.cutaway) {
    const hdr = graph.header as Record<string, unknown>;
    const shots = graph.storyboard ?? [];
    const rawTracks = graph.timelineTracks ?? [];
    const tracks = shots.length && !rawTracks.some((t) => t.target === "camera.position")
      ? compileStoryboardToTracks(shots, rawTracks, graph.solver.loop).tracks
      : rawTracks;
    const candidateScene: SceneIr = {
      schema_version: "motion-scene-ir-v1",
      scene_id: typeof hdr.sceneId === "string" && hdr.sceneId ? hdr.sceneId : `uxml_${ns}`,
      title: typeof hdr.title === "string" && hdr.title ? hdr.title : filename.replace(/\.uxml$/i, ""),
      description: typeof hdr.description === "string" ? hdr.description : undefined,
      provenance: (hdr.provenance as SceneIr["provenance"]) ?? "EXTERNAL_REFERENCE",
      domain_packs: Array.isArray(hdr.domainPacks) ? (hdr.domainPacks as string[]) : ["process-piping"],
      units: { length: opts.targetSceneUnit, time: "s" },
      scope_notice: typeof hdr.scopeNotice === "string" && hdr.scopeNotice ? hdr.scopeNotice : `Enriched UXML (${filename}).`,
      solver: graph.solver,
      params: graph.params?.length ? graph.params : (autoSim?.params ?? []),
      rules: graph.rules?.length ? graph.rules : (autoSim?.rules ?? []),
      joints: graph.joints ?? [],
      sim_network: (graph.simCompartments?.length || graph.simLinks?.length)
        ? { compartments: graph.simCompartments ?? [], links: graph.simLinks ?? [] }
        : autoSim?.sim_network,
      scenarios: graph.scenarios?.length ? graph.scenarios : (autoSim?.scenarios ?? []),
      lighting: graph.lighting,
      camera: graph.camera,
      cutaway: graph.cutaway,
      materials,
      imported_assets: graph.importedAssets ?? [],
      nodes,
      emitters: graph.emitters ?? [],
      colliders: graph.colliders ?? [],
      annotations,
      audio_cues: graph.audioCues ?? [],
      storyboard: shots,
      macro_assembly: graph.macroAssembly,
      timeline: { tracks },
    };
    const v = validateSceneIr(candidateScene);
    if (v.ok) {
      fullScene = v.scene;
    } else {
      for (const iss of v.issues) diags.push({ severity: "warn", code: "UXML_STUDIO_FULL_PARTIAL", message: `${iss.path}: ${iss.message}` });
    }
  }

  diags.push({
    severity: "info",
    code: "UXML_OK",
    message: `Imported ${nodes.length - 1} node(s) from ${graph.components.length} UXML component(s) (${isZUp ? "Z-Up->Y-Up" : "Y-Up"}${autoSim ? `, auto-sim: ${autoSim.lineCount} line(s), ${autoSim.valveCount} valve(s)` : ""}).`,
  });

  return {
    ok: true,
    asset: {
      id: assetId, format: "uxml", source_filename: filename, source_sha256: sha,
      source_unit: sourceUnit, unit_source: unitSource, scale_to_scene: coordScale,
      schema_tag: `${parsed.profile}/${graph.schemaVersion}`,
      tessellation_status: "TOPOLOGY_NATIVE_NODES", provenance: "EXTERNAL_REFERENCE",
      summary: {
        components_source: graph.components.length,
        entity_counts: entityCounts,
        connected_groups: connectedGroups,
        up_axis: isZUp ? "Z_UP" : "Y_UP",
      },
    },
    subtree: {
      rootGroupId,
      materials,
      nodes,
      annotations,
      params: graph.params?.length ? graph.params : autoSim?.params,
      rules: graph.rules?.length ? graph.rules : autoSim?.rules,
      joints: graph.joints,
      sim_network: (graph.simCompartments?.length || graph.simLinks?.length)
        ? { compartments: graph.simCompartments ?? [], links: graph.simLinks ?? [] }
        : autoSim?.sim_network,
      scenarios: graph.scenarios?.length ? graph.scenarios : autoSim?.scenarios,
      entityCounts,
      plantCentroidSourceUnits: r3v(centroidSrc),
      connectedGroups,
      ...(fullScene ? { fullScene } : {}),
      preservedTopology: graph,
    },
    diagnostics: diags,
  };
}
