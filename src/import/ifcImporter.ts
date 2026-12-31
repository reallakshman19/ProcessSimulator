import { CLIP_MASK_MEP, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE, type AnnotationSpec, type KinematicJointSpec, type LengthUnit, type MaterialSpec, type NodeSpec, type ParamSpec, type Vec3 } from "../contracts/ir";
import { sha256Hex, slugId } from "./sha256";
import type { ImportDiagnostic, ImportOptions, ImportResult } from "./types";
import { unitScaleFactor } from "./unitScale";
import type { UxmlSubtreePayload } from "./uxml/types";

interface StepEntity { id: number; type: string; args: unknown[]; }
interface Placement3D { origin: Vec3; axisZ: Vec3; refX: Vec3; }
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const norm3 = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1]; };
function splitStepArgs(raw: string): string[] { const out: string[] = []; let depth = 0, inStr = false, start = 0; for (let i = 0; i < raw.length; i++) { const ch = raw[i]; if (ch === "'") { if (inStr && raw[i + 1] === "'") { i++; continue; } inStr = !inStr; } else if (!inStr) { if (ch === "(") depth++; else if (ch === ")") depth--; else if (ch === "," && depth === 0) { out.push(raw.slice(start, i).trim()); start = i + 1; } } } const tail = raw.slice(start).trim(); if (tail.length > 0 || out.length > 0) out.push(tail); return out; }
function parseStepValue(tok: string): unknown { const t = tok.trim(); if (!t || t === "$" || t === "*") return null; if (t.startsWith("#")) return { ref: Number.parseInt(t.slice(1), 10) }; if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'"); if (t.startsWith("(") && t.endsWith(")")) { const inner = t.slice(1, -1).trim(); return inner ? splitStepArgs(inner).map(parseStepValue) : []; } if (t.startsWith(".") && t.endsWith(".")) return t.slice(1, -1).toUpperCase(); const num = Number(t); return Number.isFinite(num) ? num : t; }
const asRef = (v: unknown): number | null => (v && typeof v === "object" && "ref" in v && typeof (v as { ref: unknown }).ref === "number" ? (v as { ref: number }).ref : null);
const asNum = (v: unknown, def = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : def);
const asStr = (v: unknown, def = ""): string => (typeof v === "string" ? v : def);

function parseIfcEntities(text: string): { schema: string; entities: Map<number, StepEntity> } {
  const schema = (text.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i)?.[1] ?? "IFC_UNKNOWN").toUpperCase();
  const dataIdx = text.indexOf("DATA;"), endIdx = text.indexOf("ENDSEC;", dataIdx >= 0 ? dataIdx : 0);
  const cleaned = (dataIdx >= 0 ? text.slice(dataIdx + 5, endIdx >= 0 ? endIdx : text.length) : text).replace(/\/\*[\s\S]*?\*\//g, " ");
  const entities = new Map<number, StepEntity>(); let cur = "", inStr = false;
  for (let i = 0; i < cleaned.length; i++) { const ch = cleaned[i]; if (ch === "'") { cur += ch; if (inStr && cleaned[i + 1] === "'") { cur += cleaned[++i]; continue; } inStr = !inStr; } else if (ch === ";" && !inStr) { const stmt = cur.trim(); cur = ""; if (!stmt.startsWith("#")) continue; const eq = stmt.indexOf("="); if (eq < 0) continue; const id = Number.parseInt(stmt.slice(1, eq).trim(), 10); if (!Number.isFinite(id)) continue; const rhs = stmt.slice(eq + 1).trim(), lp = rhs.indexOf("("), rp = rhs.lastIndexOf(")"); if (lp < 0 || rp <= lp) continue; const argStr = rhs.slice(lp + 1, rp).trim(); entities.set(id, { id, type: rhs.slice(0, lp).trim().toUpperCase(), args: argStr ? splitStepArgs(argStr).map(parseStepValue) : [] }); } else cur += ch; }
  return { schema, entities };
}
function detectIfcLengthUnit(entities: Map<number, StepEntity>): LengthUnit | null {
  for (const ent of entities.values()) { if (ent.type === "IFCSIUNIT" && asStr(ent.args[1]).toUpperCase() === "LENGTHUNIT" && asStr(ent.args[3]).toUpperCase() === "METRE") { const p = asStr(ent.args[2]).toUpperCase(); if (p === "MILLI") return "mm"; if (p === "CENTI") return "cm"; if (!p) return "m"; } else if (ent.type === "IFCCONVERSIONBASEDUNIT" && asStr(ent.args[1]).toUpperCase() === "LENGTHUNIT") { const n = asStr(ent.args[2]).toUpperCase(); if (n.includes("FOOT") || n.includes("FEET")) return "ft"; if (n.includes("INCH")) return "in"; } }
  return null;
}
function resolveAxis2Placement3D(refId: number | null, entities: Map<number, StepEntity>): Placement3D {
  const id: Placement3D = { origin: [0, 0, 0], axisZ: [0, 0, 1], refX: [1, 0, 0] }; if (!refId) return id;
  const ent = entities.get(refId); if (!ent) return id;
  if (ent.type === "IFCAXIS2PLACEMENT3D") { const loc = Array.isArray(entities.get(asRef(ent.args[0]) ?? -1)?.args[0]) ? (entities.get(asRef(ent.args[0]) ?? -1)!.args[0] as unknown[]) : []; const za = Array.isArray(entities.get(asRef(ent.args[1]) ?? -1)?.args[0]) ? (entities.get(asRef(ent.args[1]) ?? -1)!.args[0] as unknown[]) : []; const xa = Array.isArray(entities.get(asRef(ent.args[2]) ?? -1)?.args[0]) ? (entities.get(asRef(ent.args[2]) ?? -1)!.args[0] as unknown[]) : []; return { origin: [asNum(loc[0]), asNum(loc[1]), asNum(loc[2])], axisZ: za.length >= 3 ? norm3([asNum(za[0]), asNum(za[1]), asNum(za[2])]) : [0, 0, 1], refX: xa.length >= 3 ? norm3([asNum(xa[0]), asNum(xa[1]), asNum(xa[2])]) : [1, 0, 0] }; }
  if (ent.type === "IFCAXIS2PLACEMENT2D") { const loc = Array.isArray(entities.get(asRef(ent.args[0]) ?? -1)?.args[0]) ? (entities.get(asRef(ent.args[0]) ?? -1)!.args[0] as unknown[]) : []; const xa = Array.isArray(entities.get(asRef(ent.args[1]) ?? -1)?.args[0]) ? (entities.get(asRef(ent.args[1]) ?? -1)!.args[0] as unknown[]) : []; return { origin: [asNum(loc[0]), asNum(loc[1]), 0], axisZ: [0, 0, 1], refX: xa.length >= 2 ? norm3([asNum(xa[0]), asNum(xa[1]), 0]) : [1, 0, 0] }; }
  return id;
}
function resolveLocalPlacementWorld(placementRef: number | null, entities: Map<number, StepEntity>, depth = 0): { originIfc: Vec3; yawIfcRad: number } {
  if (!placementRef || depth > 16) return { originIfc: [0, 0, 0], yawIfcRad: 0 };
  const ent = entities.get(placementRef); if (!ent || ent.type !== "IFCLOCALPLACEMENT") return { originIfc: [0, 0, 0], yawIfcRad: 0 };
  const parent = resolveLocalPlacementWorld(asRef(ent.args[0]), entities, depth + 1), rel = resolveAxis2Placement3D(asRef(ent.args[1]), entities);
  const c = Math.cos(parent.yawIfcRad), s = Math.sin(parent.yawIfcRad);
  return { originIfc: [parent.originIfc[0] + rel.origin[0] * c - rel.origin[1] * s, parent.originIfc[1] + rel.origin[0] * s + rel.origin[1] * c, parent.originIfc[2] + rel.origin[2]], yawIfcRad: parent.yawIfcRad + Math.atan2(rel.refX[1], rel.refX[0]) };
}
interface ExtractedSolid { kind: "box" | "cylinder" | "extrude_profile"; localOffsetIfc: Vec3; yawOffsetIfcRad: number; width?: number; depth?: number; height?: number; radius?: number; shape2D?: [number, number][]; }
function extractSolidFromRepresentation(repRef: number | null, entities: Map<number, StepEntity>): ExtractedSolid | null {
  if (!repRef) return null;
  const prodRep = entities.get(repRef); if (!prodRep) return null;
  for (const rItem of (Array.isArray(prodRep.args[2]) ? (prodRep.args[2] as unknown[]) : [])) {
    const shapeRep = entities.get(asRef(rItem) ?? -1); if (!shapeRep) continue;
    for (const it of (Array.isArray(shapeRep.args[3]) ? (shapeRep.args[3] as unknown[]) : [])) {
      const solid = entities.get(asRef(it) ?? -1); if (!solid) continue;
      if (solid.type === "IFCEXTRUDEDAREASOLID") {
        const prof = entities.get(asRef(solid.args[0]) ?? -1), pos = resolveAxis2Placement3D(asRef(solid.args[1]), entities);
        const da = Array.isArray(entities.get(asRef(solid.args[2]) ?? -1)?.args[0]) ? (entities.get(asRef(solid.args[2]) ?? -1)!.args[0] as unknown[]) : [];
        const extDir: Vec3 = da.length >= 3 ? norm3([asNum(da[0]), asNum(da[1]), asNum(da[2])]) : [0, 0, 1];
        const depth = Math.abs(asNum(solid.args[3], 1)), yawOff = Math.atan2(pos.refX[1], pos.refX[0]);
        if (prof?.type === "IFCRECTANGLEPROFILEDEF") { const pPos = resolveAxis2Placement3D(asRef(prof.args[2]), entities); return { kind: "box", localOffsetIfc: [pos.origin[0] + pPos.origin[0] + extDir[0] * depth * 0.5, pos.origin[1] + pPos.origin[1] + extDir[1] * depth * 0.5, pos.origin[2] + pPos.origin[2] + extDir[2] * depth * 0.5], yawOffsetIfcRad: yawOff, width: Math.abs(asNum(prof.args[3], 1)), depth: Math.abs(asNum(prof.args[4], 1)), height: depth }; }
        if (prof?.type === "IFCCIRCLEPROFILEDEF") return { kind: "cylinder", localOffsetIfc: [pos.origin[0] + extDir[0] * depth * 0.5, pos.origin[1] + extDir[1] * depth * 0.5, pos.origin[2] + extDir[2] * depth * 0.5], yawOffsetIfcRad: yawOff, radius: Math.abs(asNum(prof.args[3], 0.25)), height: depth };
        if (prof?.type === "IFCARBITRARYCLOSEDPROFILEDEF") { const curve = entities.get(asRef(prof.args[2]) ?? -1); if (curve?.type === "IFCPOLYLINE" && Array.isArray(curve.args[0])) { const pts: [number, number][] = []; for (const pRef of curve.args[0] as unknown[]) { const arr = Array.isArray(entities.get(asRef(pRef) ?? -1)?.args[0]) ? (entities.get(asRef(pRef) ?? -1)!.args[0] as unknown[]) : []; if (arr.length >= 2) pts.push([asNum(arr[0]), asNum(arr[1])]); } if (pts.length >= 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-4) pts.pop(); if (pts.length >= 3) return { kind: "extrude_profile", localOffsetIfc: [...pos.origin], yawOffsetIfcRad: yawOff, shape2D: pts, height: depth }; } }
      } else if (solid.type === "IFCBOUNDINGBOX") { const ca = Array.isArray(entities.get(asRef(solid.args[0]) ?? -1)?.args[0]) ? (entities.get(asRef(solid.args[0]) ?? -1)!.args[0] as unknown[]) : []; const xDim = Math.abs(asNum(solid.args[1], 1)), yDim = Math.abs(asNum(solid.args[2], 1)), zDim = Math.abs(asNum(solid.args[3], 1)); return { kind: "box", localOffsetIfc: [asNum(ca[0]) + xDim * 0.5, asNum(ca[1]) + yDim * 0.5, asNum(ca[2]) + zDim * 0.5], yawOffsetIfcRad: 0, width: xDim, depth: yDim, height: zDim }; }
    }
  }
  return null;
}

const SUPPORTED_IFC_PRODUCTS = new Set(["IFCWALL", "IFCWALLSTANDARDCASE", "IFCCURTAINWALL", "IFCSLAB", "IFCROOF", "IFCCOLUMN", "IFCBEAM", "IFCMEMBER", "IFCSTAIR", "IFCSTAIRFLIGHT", "IFCWINDOW", "IFCDOOR", "IFCDUCTSEGMENT", "IFCPIPESEGMENT", "IFCFLOWSEGMENT"]);

export async function importIfc(filename: string, buffer: ArrayBuffer, opts: ImportOptions): Promise<ImportResult> {
  const diags: ImportDiagnostic[] = [], text = new TextDecoder("utf-8").decode(buffer);
  if (!text.includes("ISO-10303-21") || !/FILE_SCHEMA\s*\(\s*\(\s*'IFC/i.test(text)) return { ok: false, diagnostics: [{ severity: "error", code: "IFC_INVALID_HEADER", message: "Not a valid ISO-10303-21 IFC STEP-P21 file." }] };
  const { schema, entities } = parseIfcEntities(text), headerUnit = detectIfcLengthUnit(entities);
  let sourceUnit: LengthUnit | null = headerUnit, unitSource: "file_header" | "user_override" = "file_header";
  if (!sourceUnit) { if (opts.explicitUnitOverride) { sourceUnit = opts.explicitUnitOverride; unitSource = "user_override"; } else return { ok: false, needsUnitOverride: true, diagnostics: [{ severity: "error", code: "IFC_UNIT_MISSING", message: "IFC file is missing length unit definition (IFCSIUNIT)." }] }; }
  const scale = unitScaleFactor(sourceUnit, opts.targetSceneUnit);
  const storeys: { id: number; name: string; elevation: number; levelIndex: number }[] = [];
  for (const ent of entities.values()) if (ent.type === "IFCBUILDINGSTOREY") storeys.push({ id: ent.id, name: asStr(ent.args[2], `Storey #${ent.id}`), elevation: asNum(ent.args[9], 0), levelIndex: 1 });
  storeys.sort((a, b) => a.elevation - b.elevation); storeys.forEach((st, idx) => { st.levelIndex = idx + 1; });
  const storeyById = new Map(storeys.map((s) => [s.id, s])), productToStorey = new Map<number, { id: number; name: string; levelIndex: number }>();
  for (const ent of entities.values()) if (ent.type === "IFCRELCONTAINEDINSPATIALSTRUCTURE") { const st = storeyById.get(asRef(ent.args[5]) ?? -1); if (!st) continue; for (const el of (Array.isArray(ent.args[4]) ? (ent.args[4] as unknown[]) : [])) { const eid = asRef(el); if (eid !== null) productToStorey.set(eid, st); } }
  const sha = await sha256Hex(buffer), assetId = slugId("ifc", filename, sha), rootGroupId = `grp_${assetId}`;
  const materials: MaterialSpec[] = [
    { id: `${assetId}_m_wall`, preset: "plaster", color: "#e2e8f0", metalness: 0.03, roughness: 0.88, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_slab`, preset: "concrete", color: "#cbd5e1", metalness: 0.06, roughness: 0.86, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_struct`, preset: "concrete", color: "#94a3b8", metalness: 0.14, roughness: 0.72, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_roof`, preset: "timber", color: "#b45309", metalness: 0.06, roughness: 0.76, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_glass`, preset: "glass", color: "#38bdf8", metalness: 0.1, roughness: 0.12, opacity: 0.3 },
    { id: `${assetId}_m_door`, preset: "timber", color: "#d97706", metalness: 0.05, roughness: 0.68, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_mep`, preset: "steel", color: "#0ea5e9", metalness: 0.55, roughness: 0.35, opacity: 1.0, edge_outline: true },
  ];
  const pending: { ent: StepEntity; solid: ExtractedSolid; worldIfc: Vec3; yawIfcRad: number; levelTag: string }[] = [];
  for (const ent of entities.values()) { if (!SUPPORTED_IFC_PRODUCTS.has(ent.type)) continue; const solid = extractSolidFromRepresentation(asRef(ent.args[6]), entities); if (!solid) continue; const pl = resolveLocalPlacementWorld(asRef(ent.args[5]), entities), c = Math.cos(pl.yawIfcRad), s = Math.sin(pl.yawIfcRad), st = productToStorey.get(ent.id); pending.push({ ent, solid, worldIfc: [pl.originIfc[0] + solid.localOffsetIfc[0] * c - solid.localOffsetIfc[1] * s, pl.originIfc[1] + solid.localOffsetIfc[0] * s + solid.localOffsetIfc[1] * c, pl.originIfc[2] + solid.localOffsetIfc[2]], yawIfcRad: pl.yawIfcRad + solid.yawOffsetIfcRad, levelTag: `level:${st ? st.levelIndex : 1}` }); }
  if (!pending.length) return { ok: false, diagnostics: [...diags, { severity: "error", code: "IFC_NO_SUPPORTED_SOLIDS", message: "No supported IFC building elements found." }] };
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pending) { const [x, y, z] = p.worldIfc; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; }
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, baseZ = Number.isFinite(minZ) ? minZ : 0, autoInstance = opts.ifcOptions?.autoInstanceColumns !== false;
  const nodes: NodeSpec[] = [{ id: rootGroupId, parent_id: null, name: `IFC BIM: ${filename} (${schema})`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, tags: ["source:ifc", `schema:${schema}`] }];
  const counts: Record<string, number> = {}, bump = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  for (const { ent, solid, worldIfc, yawIfcRad, levelTag } of pending) {
    const tx = r3((worldIfc[0] - cx) * scale), ty = r3((worldIfc[2] - baseZ) * scale), tz = r3(-(worldIfc[1] - cy) * scale), yawDeg = r3((yawIfcRad * 180) / Math.PI), t = ent.type;
    let matId = `${assetId}_m_wall`, clipMask = CLIP_MASK_SHELL_WALLS, clippable = true, layerTag = "layer:walls", isInst = false;
    if (t === "IFCSLAB") { matId = `${assetId}_m_slab`; layerTag = "layer:slab"; }
    else if (t === "IFCROOF") { matId = `${assetId}_m_roof`; layerTag = "layer:roof"; }
    else if (t === "IFCCOLUMN" || t === "IFCBEAM" || t === "IFCMEMBER" || t.startsWith("IFCSTAIR")) { matId = `${assetId}_m_struct`; clipMask = CLIP_MASK_STRUCTURE; layerTag = "layer:structure"; isInst = autoInstance && (t === "IFCCOLUMN" || t === "IFCBEAM"); }
    else if (t === "IFCWINDOW" || t === "IFCCURTAINWALL") { matId = `${assetId}_m_glass`; layerTag = "layer:glazing"; }
    else if (t === "IFCDOOR") { matId = `${assetId}_m_door`; clipMask = CLIP_MASK_STRUCTURE; clippable = false; layerTag = "layer:doors"; }
    else if (t === "IFCDUCTSEGMENT" || t === "IFCPIPESEGMENT" || t === "IFCFLOWSEGMENT") { matId = `${assetId}_m_mep`; clipMask = CLIP_MASK_MEP; layerTag = "layer:mep"; }
    let geom: Record<string, unknown>, rotDeg: Vec3 = [0, yawDeg, 0], pivot: Vec3 | undefined, instanceKey: string | undefined;
    if (solid.kind === "cylinder") { const rad = r3((solid.radius ?? 0.25) * scale), h = r3((solid.height ?? 1) * scale); geom = { radius: rad, height: h }; if (isInst) instanceKey = `ifc:${t}:cyl:${rad}x${h}:${matId}`; }
    else if (solid.kind === "extrude_profile" && solid.shape2D) { geom = { shape: solid.shape2D.map(([px, py]) => [r3(px * scale), r3(py * scale)]), depth: r3((solid.height ?? 1) * scale), bevel: 0 }; rotDeg = [-90, yawDeg, 0]; }
    else { const w = r3((solid.width ?? 1) * scale), d = r3((solid.depth ?? 0.25) * scale), h = r3((solid.height ?? 3) * scale); geom = { width: w, height: h, depth: d }; if (t === "IFCDOOR") pivot = [r3(-w * 0.5), 0, 0]; if (isInst) instanceKey = `ifc:${t}:box:${w}x${h}x${d}:${matId}`; }
    nodes.push({ id: `${assetId}_${ent.id}`, parent_id: rootGroupId, name: `${asStr(ent.args[2], `${t}_${ent.id}`)} (${t.replace(/^IFC/, "")})`, kind: solid.kind, material_id: matId, position: [tx, ty, tz], rotation_deg: rotDeg, scale: [1, 1, 1], pivot, visible: true, clippable, clip_mask: clipMask, instance_key: instanceKey, tags: [levelTag, layerTag, `ifc:${t}`], reveal: { axis: "y", progress: 1.0 }, geom });
    bump(t);
  }
  const params: ParamSpec[] = [], joints: KinematicJointSpec[] = [];
  if (opts.ifcOptions?.autoFloorLiftJoint !== false && storeys.length >= 2) {
    params.push({ id: "floor_lift", label: "IFC Floor-Lift Explode", unit: "x", value: 0, min: 0, max: 1, step: 0.02, provenance: "external_reference", control: "slider" });
    joints.push({ id: `j_${assetId}_floor_lift`, kind: "explode_group", target_tags: storeys.slice(1).map((s) => `level:${s.levelIndex}`), mode: "vertical_floor_lift", factor_param: "floor_lift", step_spacing: opts.ifcOptions?.floorLiftSpacing ?? (opts.targetSceneUnit === "mm" ? 2000 : 2.0) });
  }
  const annotations: AnnotationSpec[] = [{ id: `ann_${assetId}_hdr`, kind: "label", text: filename.replace(/\.ifc$/i, ""), subtext: `${schema} • ${storeys.length || 1} storey(s) • ${pending.length} BIM elements`, anchor: [0, r3((maxZ - baseZ) * scale + 1.2 * (opts.targetSceneUnit === "mm" ? 1000 : 1)), 0], offset_px: [0, -24] }];
  diags.push({ severity: "info", code: "IFC_BIM_OK", message: `Imported ${schema} BIM (${sourceUnit}): ${storeys.length || 1} storey(s), ${pending.length} elements.` });
  const subtree: UxmlSubtreePayload = { rootGroupId, materials, nodes, annotations, params, joints, cutawayAxis: "z", entityCounts: { ...counts, STOREYS: storeys.length || 1 }, plantCentroidSourceUnits: [r3(cx), r3(cy), r3(baseZ)], connectedGroups: Math.max(1, storeys.length) };
  return { ok: true, asset: { id: assetId, format: "ifc", source_filename: filename, source_sha256: sha, source_unit: sourceUnit, unit_source: unitSource, scale_to_scene: scale, schema_tag: schema, tessellation_status: "IFC_BIM_NATIVE_NODES", provenance: "EXTERNAL_REFERENCE", summary: { schema, storeys: storeys.map((s) => ({ name: s.name, level: `level:${s.levelIndex}`, elevation: s.elevation })), entity_counts: counts, node_count: nodes.length, instanced_nodes: nodes.filter((n) => Boolean(n.instance_key)).length, auto_floor_lift: joints.length > 0 } }, subtree, diagnostics: diags };
}
