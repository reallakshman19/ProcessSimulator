import * as THREE from "three";
import type { Vec3 } from "../../contracts/ir";
import type { CardinalDir } from "./types";
const RAD2DEG = 180 / Math.PI, r3 = (n: number): number => Math.round(n * 1000) / 1000;
export function parseDirectionVector(dir: CardinalDir | Vec3): Vec3 {
  if (Array.isArray(dir)) { const l = Math.hypot(dir[0], dir[1], dir[2]); return l < 1e-9 ? [1, 0, 0] : [dir[0] / l, dir[1] / l, dir[2] / l]; }
  switch (dir) { case "+X": return [1, 0, 0]; case "-X": return [-1, 0, 0]; case "+Y": return [0, 1, 0]; case "-Y": return [0, -1, 0]; case "+Z": return [0, 0, 1]; case "-Z": return [0, 0, -1]; default: return [1, 0, 0]; }
}
export const addV = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const subV = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const distV = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const midV = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
export const normV = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0]; };
export function alignYAxisToVectorDeg(dir: Vec3): Vec3 {
  const v = new THREE.Vector3(dir[0], dir[1], dir[2]); if (v.lengthSq() < 1e-12) return [0, 0, 0];
  v.normalize(); const up = new THREE.Vector3(0, 1, 0), dot = up.dot(v);
  if (dot > 0.99999) return [0, 0, 0]; if (dot < -0.99999) return [180, 0, 0];
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, v), "XYZ");
  return [r3(e.x * RAD2DEG), r3(e.y * RAD2DEG), r3(e.z * RAD2DEG)];
}
export function computeBendSetback(dIn: Vec3, dOut: Vec3, bendRadius: number): { turnRad: number; setback: number } {
  const turnRad = Math.acos(Math.max(-0.9999, Math.min(0.9999, dIn[0] * dOut[0] + dIn[1] * dOut[1] + dIn[2] * dOut[2])));
  return turnRad < 1e-4 ? { turnRad: 0, setback: 0 } : { turnRad, setback: bendRadius * Math.tan(turnRad * 0.5) };
}
