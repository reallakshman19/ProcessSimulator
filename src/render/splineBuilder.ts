import * as THREE from "three";
import type { Vec3 } from "../contracts/ir";
export type PipeCornerMode = "fillet_elbow" | "catmull_rom";
export interface PipeSplineConfig { points: Vec3[]; radius: number; cornerMode: PipeCornerMode; bendRadius: number; tubularSegments: number; closed: boolean; }
class CircularArcCurve3 extends THREE.Curve<THREE.Vector3> {
  constructor(private center: THREE.Vector3, private uAxis: THREE.Vector3, private vAxis: THREE.Vector3, private radius: number, private sweepRad: number) { super(); }
  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 { const a = t * this.sweepRad; return target.copy(this.center).addScaledVector(this.uAxis, Math.cos(a) * this.radius).addScaledVector(this.vAxis, Math.sin(a) * this.radius); }
}
export function extractPipeSplineConfig(geom?: Record<string, unknown>): PipeSplineConfig {
  const rawPts = geom?.points, points: Vec3[] = Array.isArray(rawPts) && rawPts.length >= 2 ? (rawPts as Vec3[]).map((p) => [p[0], p[1], p[2]]) : [[-2, 0, 0], [0, 0.8, 0], [2, 0, 0]];
  const radius = typeof geom?.radius === "number" && geom.radius > 0 ? geom.radius : 0.2;
  const cornerMode: PipeCornerMode = geom?.corner_mode === "catmull_rom" ? "catmull_rom" : "fillet_elbow";
  const bendRadius = typeof geom?.bend_radius === "number" && geom.bend_radius >= 0 ? geom.bend_radius : Math.max(radius * 2.5, 0.45);
  const tubularSegments = typeof geom?.tubular_segments === "number" && geom.tubular_segments >= 8 ? Math.min(256, Math.round(geom.tubular_segments)) : 64;
  return { points, radius, cornerMode, bendRadius, tubularSegments, closed: Boolean(geom?.closed) };
}
export function buildPipeCurve(cfg: PipeSplineConfig): THREE.Curve<THREE.Vector3> {
  const vecs = cfg.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  if (vecs.length < 2) return new THREE.LineCurve3(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0));
  if (cfg.cornerMode === "catmull_rom" || vecs.length === 2 || cfg.bendRadius <= 1e-4) return new THREE.CatmullRomCurve3(vecs, cfg.closed, "centripetal", 0.5);
  const path = new THREE.CurvePath<THREE.Vector3>(); let cursor = vecs[0].clone();
  for (let i = 1; i < vecs.length - 1; i++) {
    const prev = vecs[i - 1], curr = vecs[i], next = vecs[i + 1], vIn = new THREE.Vector3().subVectors(curr, prev), vOut = new THREE.Vector3().subVectors(next, curr), lIn = vIn.length(), lOut = vOut.length();
    if (lIn < 1e-5 || lOut < 1e-5) continue;
    const dIn = vIn.divideScalar(lIn), dOut = vOut.divideScalar(lOut), turn = Math.acos(THREE.MathUtils.clamp(dIn.dot(dOut), -0.9995, 0.9995));
    if (turn < 0.02 || turn > Math.PI - 0.02) { if (cursor.distanceTo(curr) > 1e-5) path.add(new THREE.LineCurve3(cursor.clone(), curr.clone())); cursor = curr.clone(); continue; }
    const ht = Math.tan(turn * 0.5), sb = Math.min(cfg.bendRadius * ht, Math.min(lIn, lOut) * 0.45), eR = sb / Math.max(ht, 1e-5), tS = curr.clone().addScaledVector(dIn, -sb), tE = curr.clone().addScaledVector(dOut, sb);
    if (cursor.distanceTo(tS) > 1e-5) path.add(new THREE.LineCurve3(cursor.clone(), tS.clone()));
    const planeN = new THREE.Vector3().crossVectors(dIn, dOut).normalize(), inward = new THREE.Vector3().crossVectors(planeN, dIn).normalize(), center = tS.clone().addScaledVector(inward, eR), uAxis = new THREE.Vector3().subVectors(tS, center).normalize();
    path.add(new CircularArcCurve3(center, uAxis, dIn.clone().normalize(), eR, turn)); cursor = tE;
  }
  const last = vecs[vecs.length - 1]; if (cursor.distanceTo(last) > 1e-5) path.add(new THREE.LineCurve3(cursor.clone(), last.clone()));
  return path.curves.length ? path : new THREE.LineCurve3(vecs[0], last);
}
export const computePipeTotalLength = (cfg: PipeSplineConfig): number => buildPipeCurve(cfg).getLength();
