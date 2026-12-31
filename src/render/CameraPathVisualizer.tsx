import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { CameraPathMode, TrackSpec, Vec3 } from "../contracts/ir";
import type { SelectedCameraWaypoint } from "../contracts/ir";
export type { SelectedCameraWaypoint } from "../contracts/ir";
interface Props { posTrack?: TrackSpec; tgtTrack?: TrackSpec; pathMode: CameraPathMode; liveCamPos?: Vec3; liveCamTarget?: Vec3; selectedCamWp: SelectedCameraWaypoint | null; onSelectCamWp: (wp: SelectedCameraWaypoint) => void; registerCamWpRef: (key: string, obj: THREE.Object3D | null) => void; }
const cr = (p0: number, p1: number, p2: number, p3: number, u: number) => 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
function sample(track: TrackSpec | undefined, smooth: boolean): Float32Array {
  if (!track || track.keyframes.length < 2) return new Float32Array(0);
  const pts = track.keyframes.map((k) => (Array.isArray(k.v) ? (k.v as Vec3) : null)).filter((v): v is Vec3 => v !== null);
  if (pts.length < 2) return new Float32Array(0);
  const out: number[] = [], st = smooth && pts.length >= 3 ? 18 : 2;
  for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; for (let s = 0; s < st; s++) { const u = s / st; out.push(...(smooth && pts.length >= 3 ? [cr(p0[0], p1[0], p2[0], p3[0], u), cr(p0[1], p1[1], p2[1], p3[1], u), cr(p0[2], p1[2], p2[2], p3[2], u)] : [p1[0] + (p2[0] - p1[0]) * u, p1[1] + (p2[1] - p1[1]) * u, p1[2] + (p2[2] - p1[2]) * u])); } }
  out.push(...pts[pts.length - 1]); return new Float32Array(out);
}
export function CameraPathVisualizer({ posTrack, tgtTrack, pathMode, liveCamPos, liveCamTarget, selectedCamWp, onSelectCamWp, registerCamWpRef }: Props) {
  const smooth = pathMode === "catmull_rom_spline";
  const posGeo = useMemo(() => { const a = sample(posTrack, smooth); if (a.length < 6) return null; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); return g; }, [posTrack, smooth]);
  const tgtGeo = useMemo(() => { const a = sample(tgtTrack, smooth); if (a.length < 6) return null; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); return g; }, [tgtTrack, smooth]);
  const posMat = useMemo(() => new THREE.LineBasicMaterial({ color: "#38bdf8" }), []);
  const tgtMat = useMemo(() => new THREE.LineBasicMaterial({ color: "#f59e0b", transparent: true, opacity: 0.75 }), []);
  const posLine = useMemo(() => (posGeo ? new THREE.Line(posGeo, posMat) : null), [posGeo, posMat]);
  const tgtLine = useMemo(() => (tgtGeo ? new THREE.Line(tgtGeo, tgtMat) : null), [tgtGeo, tgtMat]);
  useEffect(() => () => { posGeo?.dispose(); tgtGeo?.dispose(); }, [posGeo, tgtGeo]);
  useEffect(() => () => { posMat.dispose(); tgtMat.dispose(); }, [posMat, tgtMat]);
  const q = useMemo(() => liveCamPos && liveCamTarget ? new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(...liveCamPos), new THREE.Vector3(...liveCamTarget), new THREE.Vector3(0, 1, 0))) : null, [liveCamPos, liveCamTarget]);
  return (
    <group>
      {posLine && <primitive object={posLine} />}
      {tgtLine && <primitive object={tgtLine} />}
      {(posTrack?.keyframes ?? []).map((kf, i) => Array.isArray(kf.v) ? <mesh key={`p_${i}`} ref={(el) => registerCamWpRef(`cam::position::${i}`, el)} position={kf.v as Vec3} onClick={(e) => { e.stopPropagation(); onSelectCamWp({ kind: "position", index: i }); }}><octahedronGeometry args={[selectedCamWp?.kind === "position" && selectedCamWp.index === i ? 0.34 : 0.25, 0]} /><meshBasicMaterial color={selectedCamWp?.kind === "position" && selectedCamWp.index === i ? "#ffffff" : "#38bdf8"} /></mesh> : null)}
      {(tgtTrack?.keyframes ?? []).map((kf, i) => Array.isArray(kf.v) ? <mesh key={`t_${i}`} ref={(el) => registerCamWpRef(`cam::target::${i}`, el)} position={kf.v as Vec3} onClick={(e) => { e.stopPropagation(); onSelectCamWp({ kind: "target", index: i }); }}><boxGeometry args={[0.24, 0.24, 0.24]} /><meshBasicMaterial color={selectedCamWp?.kind === "target" && selectedCamWp.index === i ? "#ffffff" : "#f59e0b"} /></mesh> : null)}
      {liveCamPos && q && <group position={liveCamPos} quaternion={q}><mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.45]}><coneGeometry args={[0.38, 0.85, 4]} /><meshBasicMaterial color="#22d3ee" wireframe /></mesh></group>}
    </group>
  );
}
