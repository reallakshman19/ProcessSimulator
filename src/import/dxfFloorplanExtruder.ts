import { CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE, type AnnotationSpec, type MaterialSpec, type NodeSpec, type Vec3 } from "../contracts/ir";
import type { DxfFloorplanOptions, ImportDiagnostic } from "./types";
import type { UxmlSubtreePayload } from "./uxml/types";

export interface RawDxfEntity { type: string; tags: [number, string][]; vertices?: [number, number, number][]; }
export type FloorplanLayerRole = "wall" | "slab" | "column" | "glazing" | "door" | "ignore";
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const getNum = (tags: [number, string][], code: number, def = 0): number => { for (const [c, v] of tags) if (c === code) { const n = Number.parseFloat(v); return Number.isFinite(n) ? n : def; } return def; };
const getStr = (tags: [number, string][], code: number, def = ""): string => { for (const [c, v] of tags) if (c === code) return v; return def; };

export function classifyDxfLayerRole(layerRaw: string, defaultRole: FloorplanLayerRole = "wall"): FloorplanLayerRole {
  const up = layerRaw.trim().toUpperCase();
  if (!up || up === "0") return defaultRole;
  if (/(DEFPOINTS|TEXT|ANNO|DIM|GRID|AXIS|HATCH|FURN|TITLE)/.test(up)) return "ignore";
  if (/(SLAB|FLOR|FLOOR|ROOF|DECK|OUTLINE|FOOTPRINT)/.test(up)) return "slab";
  if (/(COL|PILLAR|POST|STRUCT|STAIR)/.test(up)) return "column";
  if (/(GLAZ|WIND|CURTAIN|GLASS|MULL)/.test(up)) return "glazing";
  if (/(DOOR|ENTRY|GATE)/.test(up)) return "door";
  if (/(WALL|PART|EXT|INT|SHELL|CORE)/.test(up)) return "wall";
  return defaultRole;
}
function extractLwPolyline2D(tags: [number, string][]): { pts: [number, number][]; closed: boolean } {
  const pts: [number, number][] = []; let flag = 0, curX: number | null = null;
  for (const [c, v] of tags) { if (c === 70) flag = Number.parseInt(v, 10) || 0; else if (c === 10) { const x = Number.parseFloat(v); if (Number.isFinite(x)) curX = x; } else if (c === 20 && curX !== null) { const y = Number.parseFloat(v); if (Number.isFinite(y)) pts.push([curX, y]); curX = null; } }
  let closed = (flag & 1) === 1;
  if (pts.length >= 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-4) { pts.pop(); closed = true; }
  return { pts, closed };
}
function polygonArea2D(pts: [number, number][]): number { let a = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; } return Math.abs(a) * 0.5; }
function polygonBbox2D(pts: [number, number][]) { let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity; for (const [x, y] of pts) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; } return { minX, maxX, minY, maxY }; }

export function extrudeDxfFloorplanSubtree(assetId: string, filename: string, entities: RawDxfEntity[], scaleToScene: number, targetSceneUnit: "m" | "mm" | "ft", opts: DxfFloorplanOptions = {}): { subtree: UxmlSubtreePayload; diagnostics: ImportDiagnostic[]; bboxMin: Vec3; bboxMax: Vec3 } {
  const uf = targetSceneUnit === "mm" ? 1000 : targetSceneUnit === "ft" ? 3.28084 : 1;
  const wallH = opts.wallHeight ?? 3.0 * uf, wallT = opts.wallThickness ?? 0.22 * uf, slabT = opts.slabThickness ?? 0.24 * uf, winSill = opts.windowSillHeight ?? 0.9 * uf, winH = opts.windowHeight ?? 1.5 * uf, doorH = opts.doorHeight ?? 2.15 * uf;
  const defaultRole: FloorplanLayerRole = opts.defaultLayerRole ?? "wall";
  const diags: ImportDiagnostic[] = [], counts: Record<string, number> = {}, bump = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  interface Seg2D { ax: number; ay: number; bx: number; by: number; role: FloorplanLayerRole; layer: string }
  interface Poly2D { pts: [number, number][]; role: FloorplanLayerRole; layer: string }
  interface Circle2D { cx: number; cy: number; r: number; role: FloorplanLayerRole; layer: string }
  const segs: Seg2D[] = [], closedPolys: Poly2D[] = [], circles: Circle2D[] = [];
  for (const ent of entities) {
    const layer = getStr(ent.tags, 8, "0"), role = classifyDxfLayerRole(layer, defaultRole);
    if (role === "ignore") continue;
    if (ent.type === "LINE") { const ax = getNum(ent.tags, 10) * scaleToScene, ay = getNum(ent.tags, 20) * scaleToScene, bx = getNum(ent.tags, 11) * scaleToScene, by = getNum(ent.tags, 21) * scaleToScene; if (Math.hypot(bx - ax, by - ay) > 1e-4) segs.push({ ax, ay, bx, by, role, layer }); }
    else if (ent.type === "LWPOLYLINE") { const { pts, closed } = extractLwPolyline2D(ent.tags), scaled: [number, number][] = pts.map(([x, y]) => [x * scaleToScene, y * scaleToScene]); if (scaled.length < 2) continue; if (closed && scaled.length >= 3) closedPolys.push({ pts: scaled, role, layer }); else for (let i = 0; i < scaled.length - 1; i++) if (Math.hypot(scaled[i + 1][0] - scaled[i][0], scaled[i + 1][1] - scaled[i][1]) > 1e-4) segs.push({ ax: scaled[i][0], ay: scaled[i][1], bx: scaled[i + 1][0], by: scaled[i + 1][1], role, layer }); }
    else if (ent.type === "POLYLINE" && ent.vertices && ent.vertices.length >= 2) { const flag = getNum(ent.tags, 70, 0), scaled: [number, number][] = ent.vertices.map((v) => [v[0] * scaleToScene, v[1] * scaleToScene]); if ((flag & 1) === 1 && scaled.length >= 3) closedPolys.push({ pts: scaled, role, layer }); else for (let i = 0; i < scaled.length - 1; i++) if (Math.hypot(scaled[i + 1][0] - scaled[i][0], scaled[i + 1][1] - scaled[i][1]) > 1e-4) segs.push({ ax: scaled[i][0], ay: scaled[i][1], bx: scaled[i + 1][0], by: scaled[i + 1][1], role, layer }); }
    else if (ent.type === "CIRCLE") { const cx = getNum(ent.tags, 10) * scaleToScene, cy = getNum(ent.tags, 20) * scaleToScene, r = Math.abs(getNum(ent.tags, 40) * scaleToScene); if (r > 1e-4) circles.push({ cx, cy, r, role: role === "wall" ? "column" : role, layer }); }
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const addPt = (x: number, y: number) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; };
  for (const s of segs) { addPt(s.ax, s.ay); addPt(s.bx, s.by); } for (const p of closedPolys) for (const [x, y] of p.pts) addPt(x, y); for (const c of circles) { addPt(c.cx - c.r, c.cy - c.r); addPt(c.cx + c.r, c.cy + c.r); }
  const cx0 = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0, cy0 = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0, rootGroupId = `grp_${assetId}`;
  const materials: MaterialSpec[] = [
    { id: `${assetId}_m_wall`, preset: "plaster", color: "#e2e8f0", metalness: 0.04, roughness: 0.88, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_slab`, preset: "concrete", color: "#cbd5e1", metalness: 0.06, roughness: 0.86, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_col`, preset: "concrete", color: "#94a3b8", metalness: 0.1, roughness: 0.78, opacity: 1.0, edge_outline: true },
    { id: `${assetId}_m_glass`, preset: "glass", color: "#38bdf8", metalness: 0.1, roughness: 0.12, opacity: 0.32 },
    { id: `${assetId}_m_door`, preset: "timber", color: "#d97706", metalness: 0.05, roughness: 0.7, opacity: 1.0, edge_outline: true },
  ];
  const nodes: NodeSpec[] = [{ id: rootGroupId, parent_id: null, name: `Floorplan 3D: ${filename}`, kind: "group", position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, tags: ["level:1", "source:dxf_floorplan"] }];
  const emitSeg = (s: Seg2D, idx: number) => {
    const ax = s.ax - cx0, az = -(s.ay - cy0), bx = s.bx - cx0, bz = -(s.by - cy0), dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz); if (len < 1e-4) return;
    const yawDeg = r3((-Math.atan2(dz, dx) * 180) / Math.PI), mx = r3((ax + bx) * 0.5), mz = r3((az + bz) * 0.5);
    if (s.role === "glazing") { nodes.push({ id: `${assetId}_glaz_${idx}`, parent_id: rootGroupId, name: `Glazing ${idx + 1}`, kind: "box", material_id: `${assetId}_m_glass`, position: [mx, r3(slabT + winSill + winH * 0.5), mz], rotation_deg: [0, yawDeg, 0], scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["level:1", "layer:glazing"], geom: { width: r3(len), height: r3(winH), depth: r3(Math.max(0.04 * uf, wallT * 0.25)) } }); bump("GLAZING"); return; }
    if (s.role === "door") { nodes.push({ id: `${assetId}_door_${idx}`, parent_id: rootGroupId, name: `Door Leaf ${idx + 1}`, kind: "box", material_id: `${assetId}_m_door`, position: [mx, r3(slabT + doorH * 0.5), mz], rotation_deg: [0, yawDeg, 0], scale: [1, 1, 1], pivot: [r3(-len * 0.5), 0, 0], visible: true, clippable: false, clip_mask: CLIP_MASK_STRUCTURE, tags: ["level:1", "layer:doors"], geom: { width: r3(len), height: r3(doorH), depth: r3(Math.max(0.05 * uf, wallT * 0.35)) } }); bump("DOOR"); return; }
    nodes.push({ id: `${assetId}_wall_seg_${idx}`, parent_id: rootGroupId, name: `Wall Run ${idx + 1}`, kind: "box", material_id: `${assetId}_m_wall`, position: [mx, r3(slabT + wallH * 0.5), mz], rotation_deg: [0, yawDeg, 0], scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["level:1", "layer:walls"], reveal: { axis: "y", progress: 1.0 }, geom: { width: r3(len), height: r3(wallH), depth: r3(wallT) } }); bump("WALL_RUN");
  };
  segs.forEach(emitSeg);
  closedPolys.forEach((poly, idx) => {
    const bb = polygonBbox2D(poly.pts), w = bb.maxX - bb.minX, d = bb.maxY - bb.minY, area = polygonArea2D(poly.pts); if (area < 1e-6) return;
    if (poly.role === "slab") { nodes.push({ id: `${assetId}_slab_${idx}`, parent_id: rootGroupId, name: `Floor Slab ${idx + 1}`, kind: "extrude_profile", material_id: `${assetId}_m_slab`, position: [0, 0, 0], rotation_deg: [-90, 0, 0], scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["level:1", "layer:slab"], geom: { shape: poly.pts.map(([x, y]) => [r3(x - cx0), r3(y - cy0)]), depth: r3(slabT), bevel: 0 } }); bump("SLAB"); return; }
    if (poly.role === "column") { const px = r3((bb.minX + bb.maxX) * 0.5 - cx0), pz = r3(-((bb.minY + bb.maxY) * 0.5 - cy0)), cw = r3(Math.max(w, 0.1 * uf)), cd = r3(Math.max(d, 0.1 * uf)); nodes.push({ id: `${assetId}_col_${idx}`, parent_id: rootGroupId, name: `Column ${idx + 1}`, kind: "box", material_id: `${assetId}_m_col`, position: [px, r3(slabT + wallH * 0.5), pz], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_STRUCTURE, instance_key: `dxf_col::${cw}x${cd}x${r3(wallH)}::${assetId}_m_col`, tags: ["level:1", "layer:structure"], reveal: { axis: "y", progress: 1.0 }, geom: { width: cw, height: r3(wallH), depth: cd } }); bump("COLUMN"); return; }
    const perim = poly.pts.reduce((acc, p, i) => { const q = poly.pts[(i + 1) % poly.pts.length]; return acc + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
    if (poly.pts.length >= 4 && area > wallT * perim * 0.85) { for (let i = 0; i < poly.pts.length; i++) emitSeg({ ax: poly.pts[i][0], ay: poly.pts[i][1], bx: poly.pts[(i + 1) % poly.pts.length][0], by: poly.pts[(i + 1) % poly.pts.length][1], role: "wall", layer: poly.layer }, segs.length + idx * 100 + i); }
    else { nodes.push({ id: `${assetId}_wall_poly_${idx}`, parent_id: rootGroupId, name: `Wall Mass ${idx + 1}`, kind: "extrude_profile", material_id: `${assetId}_m_wall`, position: [0, r3(slabT), 0], rotation_deg: [-90, 0, 0], scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_SHELL_WALLS, tags: ["level:1", "layer:walls"], reveal: { axis: "y", progress: 1.0 }, geom: { shape: poly.pts.map(([x, y]) => [r3(x - cx0), r3(y - cy0)]), depth: r3(wallH), bevel: 0 } }); bump("WALL_MASS"); }
  });
  circles.forEach((c, idx) => { const px = r3(c.cx - cx0), pz = r3(-(c.cy - cy0)), rad = r3(c.r); nodes.push({ id: `${assetId}_ccol_${idx}`, parent_id: rootGroupId, name: `Round Column ${idx + 1}`, kind: "cylinder", material_id: `${assetId}_m_col`, position: [px, r3(slabT + wallH * 0.5), pz], rotation_deg: [0, 0, 0], scale: [1, 1, 1], visible: true, clippable: true, clip_mask: CLIP_MASK_STRUCTURE, instance_key: `dxf_cyl_col::r${rad}xh${r3(wallH)}::${assetId}_m_col`, tags: ["level:1", "layer:structure"], reveal: { axis: "y", progress: 1.0 }, geom: { radius: rad, height: r3(wallH) } }); bump("COLUMN"); });
  const halfW = Number.isFinite(minX) ? (maxX - minX) * 0.5 : 1, halfD = Number.isFinite(minY) ? (maxY - minY) * 0.5 : 1;
  const annotations: AnnotationSpec[] = [{ id: `ann_${assetId}_title`, kind: "label", text: filename.replace(/\.dxf$/i, ""), subtext: `3D Floorplan • ${nodes.length - 1} extruded elements`, anchor: [0, r3(slabT + wallH + 0.5 * uf), 0], offset_px: [0, -24] }];
  diags.push({ severity: "info", code: "DXF_FLOORPLAN_3D_OK", message: `Extruded 2D DXF into ${nodes.length - 1} 3D architectural node(s).` });
  return { subtree: { rootGroupId, materials, nodes, annotations, cutawayAxis: "z", entityCounts: counts, plantCentroidSourceUnits: [r3(cx0 / Math.max(scaleToScene, 1e-9)), r3(cy0 / Math.max(scaleToScene, 1e-9)), 0], connectedGroups: 1 }, diagnostics: diags, bboxMin: [r3(-halfW), 0, r3(-halfD)], bboxMax: [r3(halfW), r3(slabT + wallH), r3(halfD)] };
}
