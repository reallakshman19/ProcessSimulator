import { useMemo } from "react";
import * as THREE from "three";
import type { ResolvedSocket } from "../macros";
function SocketArrow({ sock, selected, onSelect }: { sock: ResolvedSocket; selected: boolean; onSelect: () => void }) {
  const quat = useMemo(() => {
    const dir = new THREE.Vector3(...sock.dirWorld).normalize(), up = new THREE.Vector3(0, 1, 0);
    if (dir.dot(up) > 0.9999) return new THREE.Quaternion();
    if (dir.dot(up) < -0.9999) return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    return new THREE.Quaternion().setFromUnitVectors(up, dir);
  }, [sock.dirWorld]);
  const color = selected ? "#ffffff" : sock.role === "INLET" ? "#22d3ee" : sock.role === "OUTLET" ? "#34d399" : sock.role === "RELIEF" || sock.role === "VENT" ? "#f97316" : "#a78bfa";
  return (
    <group position={sock.posScene} quaternion={quat} onClick={(e) => { e.stopPropagation(); onSelect(); }}>
      <mesh><sphereGeometry args={[selected ? 0.14 : 0.1, 14, 14]} /><meshBasicMaterial color={color} /></mesh>
      <mesh position={[0, 0.24, 0]}><cylinderGeometry args={[0.028, 0.028, 0.38, 10]} /><meshBasicMaterial color={color} /></mesh>
      <mesh position={[0, 0.48, 0]}><coneGeometry args={[0.085, 0.18, 12]} /><meshBasicMaterial color={color} /></mesh>
    </group>
  );
}
export function SocketOverlay({ sockets, selectedSocketFqn, onSelectSocket }: { sockets: Record<string, ResolvedSocket>; selectedSocketFqn: string | null; onSelectSocket: (fqn: string) => void }) {
  const list = Object.values(sockets); if (!list.length) return null;
  return <group>{list.map((s) => <SocketArrow key={s.fqn} sock={s} selected={selectedSocketFqn === s.fqn} onSelect={() => onSelectSocket(s.fqn)} />)}</group>;
}
