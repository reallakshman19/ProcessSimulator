import * as THREE from "three";
import {
  CLIP_MASK_ALL, CLIP_MASK_SHELL_WALLS, CLIP_MASK_STRUCTURE,
  type MaterialSpec, type NodeSpec, type Vec3,
} from "../../contracts/ir";
import { alignYAxisToVectorDeg, distV, midV, normV, subV } from "./orientation";
import type { UxmlAnchor, UxmlComponent, UxmlPoint3D } from "./types";

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const r3v = (v: Vec3): Vec3 => [r3(v[0]), r3(v[1]), r3(v[2])];
const RAD2DEG = 180 / Math.PI;

type AxisPt = { x: number; y: number; z: number };

const MATERIAL_PALETTE: Record<string, Omit<MaterialSpec, "id">> = {
  plaster: { preset: "matte", color: "#e9e4da", metalness: 0.0, roughness: 0.92, opacity: 1.0 },
  "white paint": { preset: "matte", color: "#f5f5f2", metalness: 0.0, roughness: 0.8, opacity: 1.0 },
  "grey paint": { preset: "matte", color: "#9aa0a6", metalness: 0.1, roughness: 0.72, opacity: 1.0 },
  concrete: { preset: "concrete", color: "#64748b", metalness: 0.12, roughness: 0.88, opacity: 1.0 },
  brick: { preset: "matte", color: "#a5543c", metalness: 0.0, roughness: 0.92, opacity: 1.0 },
  limestone: { preset: "matte", color: "#d5cbb3", metalness: 0.0, roughness: 0.85, opacity: 1.0 },
  marble: { preset: "matte", color: "#eceae6", metalness: 0.05, roughness: 0.28, opacity: 1.0 },
  granite: { preset: "matte", color: "#5a5a5e", metalness: 0.08, roughness: 0.38, opacity: 1.0 },
  steel: { preset: "steel", color: "#94a3b8", metalness: 0.56, roughness: 0.34, opacity: 1.0 },
  "brushed steel": { preset: "steel", color: "#94a3b8", metalness: 0.56, roughness: 0.34, opacity: 1.0 },
  "stainless steel": { preset: "steel", color: "#cbd5e1", metalness: 0.72, roughness: 0.24, opacity: 1.0 },
  aluminium: { preset: "steel", color: "#cbd5e1", metalness: 0.68, roughness: 0.3, opacity: 1.0 },
  brass: { preset: "anodized", color: "#f59e0b", metalness: 0.78, roughness: 0.24, opacity: 1.0 },
  "process amber": { preset: "anodized", color: "#f59e0b", metalness: 0.78, roughness: 0.24, opacity: 1.0 },
  "black metal": { preset: "steel", color: "#334155", metalness: 0.74, roughness: 0.32, opacity: 1.0 },
  "dark process steel": { preset: "steel", color: "#334155", metalness: 0.74, roughness: 0.32, opacity: 1.0 },
  glass: { preset: "glass", color: "#94a3b8", metalness: 0.45, roughness: 0.22, opacity: 0.38 },
  "vessel shell": { preset: "glass", color: "#94a3b8", metalness: 0.52, roughness: 0.22, opacity: 0.38 },
  "fabric blue": { preset: "matte", color: "#4a6785", metalness: 0.05, roughness: 0.85, opacity: 1.0 },
  "fabric grey": { preset: "matte", color: "#7d8288", metalness: 0.05, roughness: 0.85, opacity: 1.0 },
  "white laminate": { preset: "matte", color: "#e2e8f0", metalness: 0.1, roughness: 0.45, opacity: 1.0 },
  "black laminate": { preset: "matte", color: "#26272a", metalness: 0.1, roughness: 0.45, opacity: 1.0 },
  rubber: { preset: "matte", color: "#33363a", metalness: 0.0, roughness: 0.88, opacity: 1.0 },
  water: { preset: "fluid", color: "#0284c7", metalness: 0.05, roughness: 0.14, opacity: 0.86, wave_amp: 0.055, wave_speed: 1.4 },
  oil: { preset: "fluid", color: "#d97706", metalness: 0.08, roughness: 0.16, opacity: 0.84, wave_amp: 0.06, wave_speed: 1.6 },
  "gas mist": { preset: "glass", color: "#e2e8f0", metalness: 0.0, roughness: 0.65, opacity: 0.36 },
  "demister mesh": { preset: "mesh", color: "#cbd5e1", metalness: 0.48, roughness: 0.58, opacity: 0.88 },
  "safety red": { preset: "emissive", color: "#dc2626", emissive: "#ef4444", metalness: 0.2, roughness: 0.3, opacity: 1.0 },
};

function dirToScene(v: AxisPt, isZUp: boolean): Vec3 {
  return normV(isZUp ? [v.x, v.z, -v.y] : [v.x, v.y, v.z]);
}

function crossV(a: AxisPt, b: AxisPt): AxisPt {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function eulerFromBasis(ex: Vec3, ey: Vec3, ez: Vec3): Vec3 {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...ex), new THREE.Vector3(...ey), new THREE.Vector3(...ez));
  const e = new THREE.Euler().setFromRotationMatrix(m, "XYZ");
  return r3v([e.x * RAD2DEG, e.y * RAD2DEG, e.z * RAD2DEG]);
}

function ensureG3dMaterial(name: string | undefined, materials: MaterialSpec[], ns: string, fallbackId: string): { id: string; opacity: number } {
  const key = typeof name === "string" ? name.trim().toLowerCase() : "";
  const spec = MATERIAL_PALETTE[key];
  if (!spec) return { id: fallbackId, opacity: 1 };
  const slug = key.replace(/[^a-z0-9]+/g, "_");
  const id = `uxml_g3d_${slug}_${ns}`;
  if (!materials.some((m) => m.id === id)) materials.push({ id, ...spec });
  return { id, opacity: spec.opacity };
}

function parseSolidRecord(comp: UxmlComponent): Record<string, unknown> | null {
  const eg = (comp.derived?.engineeringGeometry ?? {}) as Record<string, unknown>;
  if (eg.solidRecord && typeof eg.solidRecord === "object") return eg.solidRecord as Record<string, unknown>;
  if (typeof eg.kind === "string") return eg;
  const rawJson = (comp.rawAttributes ?? {})["ENGINEERING-GEOMETRY"];
  if (typeof rawJson === "string" && rawJson.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      return (parsed.solidRecord as Record<string, unknown> | undefined) ?? parsed;
    } catch { return null; }
  }
  return null;
}

export interface G3dMapContext {
  ns: string;
  isZUp: boolean;
  coordScale: number;
  toScene: (p: UxmlPoint3D) => Vec3;
  findA: (comp: UxmlComponent, list: UxmlAnchor[], ...rs: string[]) => Vec3 | null;
  materials: MaterialSpec[];
}

export function buildGeneral3dShapeNode(
  comp: UxmlComponent,
  ancs: UxmlAnchor[],
  nid: string,
  parentGid: string,
  lineRef: string,
  ctx: G3dMapContext,
): NodeSpec | null {
  const rec = parseSolidRecord(comp);
  if (!rec || typeof rec.kind !== "string") return null;
  const originPt = (rec.origin as UxmlPoint3D | undefined)
    ?? ancs.find((a) => a.point)?.point
    ?? (comp.rawAttributes?.origin as UxmlPoint3D | undefined);
  if (!originPt) return null;

  const xAx = (rec.xAxis as AxisPt | undefined) ?? { x: 1, y: 0, z: 0 };
  const zAx = (rec.zAxis as AxisPt | undefined) ?? { x: 0, y: 0, z: 1 };
  const yAx = crossV(zAx, xAx);
  const eu = dirToScene(xAx, ctx.isZUp), ev = dirToScene(yAx, ctx.isZUp), ew = dirToScene(zAx, ctx.isZUp);
  const pos0 = ctx.toScene(originPt);

  const raw = (comp.rawAttributes ?? {}) as Record<string, unknown>;
  const matName = typeof raw.MATERIAL === "string" ? raw.MATERIAL : (typeof comp.name === "string" ? undefined : undefined);
  const { id: matId, opacity } = ensureG3dMaterial(matName, ctx.materials, ctx.ns, `uxml_fitting_${ctx.ns}`);
  const name = String(comp.name || raw.NAME || comp.id);
  const clippable = opacity < 0.99 || /shell|vessel|drum|fluid|water|oil|cutaway/i.test(name);
  const s = ctx.coordScale;
  const kind = String(rec.kind).toUpperCase();
  const baseTags = [`line:${lineRef}`, `uxml:shape:${kind.toLowerCase()}`];

  if (kind === "WALL") {
    const len = Math.max(0.01, Number(rec.lengthMm ?? 1000) * s);
    const h = Math.max(0.01, Number(rec.heightMm ?? 2700) * s);
    const th = Math.max(0.01, Number(rec.thicknessMm ?? 150) * s);
    const holes: [number, number][][] = [];
    if (Array.isArray(rec.openings)) {
      for (const o of rec.openings as Record<string, unknown>[]) {
        const a0 = Number(o.alongMm) * s, w = Number(o.widthMm) * s, s0 = Number(o.sillMm ?? 0) * s, oh = Number(o.heightMm) * s;
        if (w > 0 && oh > 0) holes.push([[r3(a0), r3(s0)], [r3(a0 + w), r3(s0)], [r3(a0 + w), r3(s0 + oh)], [r3(a0), r3(s0 + oh)]]);
      }
    }
    const negEv: Vec3 = [-ev[0], -ev[1], -ev[2]];
    const wallPos: Vec3 = [pos0[0] + ev[0] * th * 0.5, pos0[1] + ev[1] * th * 0.5, pos0[2] + ev[2] * th * 0.5];
    return {
      id: nid, parent_id: parentGid, name, kind: "extrude_profile", material_id: matId,
      position: r3v(wallPos), rotation_deg: eulerFromBasis(eu, ew, negEv), scale: [1, 1, 1],
      visible: true, clippable, clip_mask: CLIP_MASK_SHELL_WALLS, tags: baseTags,
      geom: {
        shape: [[0, 0], [r3(len), 0], [r3(len), r3(h)], [0, r3(h)]],
        ...(holes.length ? { holes } : {}),
        depth: r3(th),
      },
    };
  }

  if (kind === "SLAB" || kind === "EXTRUSION") {
    const out = Array.isArray(rec.outline) ? (rec.outline as number[][]) : null;
    if (!out || out.length < 3) return null;
    const depth = Math.max(0.005, Number(rec.heightMm ?? 200) * s);
    const shape = out.map((p): [number, number] => [r3(p[0] * s), r3(p[1] * s)]);
    const holes = Array.isArray(rec.holes)
      ? (rec.holes as number[][][]).filter((h) => h.length >= 3).map((h) => h.map((p): [number, number] => [r3(p[0] * s), r3(p[1] * s)]))
      : [];
    const extPos: Vec3 = kind === "SLAB" ? [pos0[0] - ew[0] * depth, pos0[1] - ew[1] * depth, pos0[2] - ew[2] * depth] : pos0;
    return {
      id: nid, parent_id: parentGid, name, kind: "extrude_profile", material_id: matId,
      position: r3v(extPos), rotation_deg: eulerFromBasis(eu, ev, ew), scale: [1, 1, 1],
      visible: true, clippable, clip_mask: clippable ? CLIP_MASK_ALL : CLIP_MASK_STRUCTURE, tags: baseTags,
      geom: { shape, ...(holes.length ? { holes } : {}), depth: r3(depth) },
    };
  }

  if (kind === "REVOLVE") {
    const prof = Array.isArray(rec.profile) ? (rec.profile as number[][]) : null;
    if (!prof || prof.length < 2) return null;
    return {
      id: nid, parent_id: parentGid, name, kind: "revolve_profile", material_id: matId,
      position: r3v(pos0), rotation_deg: eulerFromBasis(ev, ew, eu), scale: [1, 1, 1],
      visible: true, clippable, clip_mask: clippable ? CLIP_MASK_ALL : CLIP_MASK_STRUCTURE, tags: baseTags,
      geom: {
        profile: prof.map((p): [number, number] => [r3(Math.max(0.001, p[0] * s)), r3(p[1] * s)]),
        segments: Math.max(12, Math.min(96, Math.round(Number(rec.segments ?? 36)))),
        ...(rec.phiStartDeg !== undefined ? { phi_start_deg: Number(rec.phiStartDeg) } : {}),
        ...(rec.phiLengthDeg !== undefined ? { phi_length_deg: Number(rec.phiLengthDeg) } : {}),
      },
    };
  }

  if (kind === "TUBE") {
    const rawPts = (rec.path ?? rec.points) as number[][] | undefined;
    if (!Array.isArray(rawPts) || rawPts.length < 2) return null;
    const worldPts = rawPts.map((p) => {
      const mPt: UxmlPoint3D = {
        x: originPt.x + p[0] * xAx.x + p[1] * yAx.x + p[2] * zAx.x,
        y: originPt.y + p[0] * xAx.y + p[1] * yAx.y + p[2] * zAx.y,
        z: originPt.z + p[0] * xAx.z + p[1] * yAx.z + p[2] * zAx.z,
      };
      return r3v(ctx.toScene(mPt));
    });
    const rad = Math.max(0.01, Number(rec.radiusMm ?? 120) * s);
    return {
      id: nid, parent_id: parentGid, name, kind: "tube", material_id: matId,
      position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1],
      visible: true, clippable: false, tags: baseTags,
      geom: {
        points: worldPts,
        radius: r3(rad),
        corner_mode: rec.cornerMode === "catmull_rom" ? "catmull_rom" : "fillet_elbow",
        bend_radius: r3(Number(rec.bendRadiusMm ?? rad / s * 1.8) * s),
        tubular_segments: Math.max(12, Math.min(200, Math.round(Number(rec.tubularSegments ?? 36)))),
        closed: Boolean(rec.closed),
      },
    };
  }

  if (kind === "COIL") {
    const h = Math.max(0.02, Number(rec.heightMm ?? 560) * s);
    const center: Vec3 = [pos0[0] + ew[0] * h * 0.5, pos0[1] + ew[1] * h * 0.5, pos0[2] + ew[2] * h * 0.5];
    return {
      id: nid, parent_id: parentGid, name, kind: "coil", material_id: matId,
      position: r3v(center), rotation_deg: eulerFromBasis(ev, ew, eu), scale: [1, 1, 1],
      visible: true, tags: baseTags,
      geom: {
        radius: r3(Math.max(0.01, Number(rec.radiusMm ?? 100) * s)),
        height: r3(h),
        turns: Math.max(1, Math.round(Number(rec.turns ?? 5))),
        ...(rec.wireRadiusMm !== undefined ? { wire_radius: r3(Math.max(0.008, Number(rec.wireRadiusMm) * s)) } : {}),
      },
    };
  }

  if (kind === "MESH_GRID") {
    const w = Math.max(0.02, Number(rec.widthMm ?? 480) * s);
    const d = Math.max(0.02, Number(rec.depthMm ?? 1600) * s);
    const h = Math.max(0.02, Number(rec.heightMm ?? 960) * s);
    const center: Vec3 = [pos0[0] + ew[0] * h * 0.5, pos0[1] + ew[1] * h * 0.5, pos0[2] + ew[2] * h * 0.5];
    return {
      id: nid, parent_id: parentGid, name, kind: "mesh_grid", material_id: matId,
      position: r3v(center), rotation_deg: eulerFromBasis(eu, ev, ew), scale: [1, 1, 1],
      visible: true, tags: baseTags,
      geom: { width: r3(w), height: r3(d), depth: r3(h) },
    };
  }

  return null;
}

function parseSectionDimensions(sectionId: string): { isChs: boolean; dMm: number; bMm: number } {
  const s = sectionId.trim().toUpperCase();
  const nums = [...s.matchAll(/(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  if (s.startsWith("CHS")) return { isChs: true, dMm: nums[0] || 219.1, bMm: nums[0] || 219.1 };
  if (s.startsWith("SHS")) return { isChs: false, dMm: nums[0] || 200, bMm: nums[0] || 200 };
  if (nums.length >= 2) return { isChs: false, dMm: nums[0] || 200, bMm: nums[1] || 150 };
  return { isChs: false, dMm: nums[0] || 200, bMm: nums[0] || 200 };
}

export function buildSteelMemberNode(
  comp: UxmlComponent,
  ancs: UxmlAnchor[],
  nid: string,
  parentGid: string,
  lineRef: string,
  ctx: G3dMapContext,
): NodeSpec | null {
  const p1 = ctx.findA(comp, ancs, "EP1"), p2 = ctx.findA(comp, ancs, "EP2");
  if (!p1 || !p2) return null;
  const fullLen = distV(p1, p2);
  if (!(fullLen > 1e-4)) return null;

  const raw = (comp.rawAttributes ?? {}) as Record<string, unknown>;
  const secId = String(comp.derived?.sectionRef ?? raw["STEEL-SECTION"] ?? "SHS 200x200x10");
  const { isChs, dMm, bMm } = parseSectionDimensions(secId);
  const s = ctx.coordScale;
  const cutA = Math.max(0, Number(raw["STEEL-CUT-START-MM"] ?? 0) * s);
  const cutB = Math.max(0, Number(raw["STEEL-CUT-END-MM"] ?? 0) * s);
  const effLen = Math.max(0.02, fullLen - cutA - cutB);
  const ax = normV(subV(p2, p1));
  const midOff = (cutA - cutB) * 0.5;
  const baseMid = midV(p1, p2);
  const pos: Vec3 = [baseMid[0] + ax[0] * midOff, baseMid[1] + ax[1] * midOff, baseMid[2] + ax[2] * midOff];
  const matName = typeof raw.MATERIAL === "string" ? raw.MATERIAL : (isChs ? "Dark process steel" : "Black metal");
  const { id: matId } = ensureG3dMaterial(matName, ctx.materials, ctx.ns, `uxml_fitting_${ctx.ns}`);
  const mark = raw["STEEL-MARK"] ? String(raw["STEEL-MARK"]) : "";
  const label = [mark, secId].filter(Boolean).join(" · ") || comp.name || comp.id;

  return {
    id: nid, parent_id: parentGid, name: label,
    kind: isChs ? "cylinder" : "box",
    material_id: matId,
    position: r3v(pos),
    rotation_deg: alignYAxisToVectorDeg(ax),
    scale: [1, 1, 1],
    visible: true,
    clip_mask: CLIP_MASK_STRUCTURE,
    tags: [`line:${lineRef}`, "uxml:steel", `section:${secId}`],
    geom: isChs
      ? { radius: r3(Math.max(0.015, dMm * s * 0.5)), height: r3(effLen) }
      : { width: r3(Math.max(0.02, bMm * s)), height: r3(effLen), depth: r3(Math.max(0.02, dMm * s)) },
  };
}
